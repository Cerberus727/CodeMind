"""
AST-aware code chunker using tree-sitter.
Splits files at function/class boundaries so each chunk is a meaningful symbol,
falling back to line-based sliding window for unsupported constructs.
"""
from pathlib import Path
from typing import List, Dict, Any
import tree_sitter_python as tspython
import tree_sitter_javascript as tsjavascript
import tree_sitter_java as tsjava
import tree_sitter_cpp as tscpp
import tree_sitter_go as tsgo
import tree_sitter_rust as tsrust
from tree_sitter import Language, Parser

from config import LANGUAGE_MAP, MAX_CHUNK_CHARS, CHUNK_OVERLAP_LINES

# ── Build language objects ────────────────────────────────────────────────────
_LANG_MODULES = {
    "python":     tspython.language(),
    "javascript": tsjavascript.language(),
    "java":       tsjava.language(),
    "cpp":        tscpp.language(),
    "go":         tsgo.language(),
    "rust":       tsrust.language(),
}

# TypeScript shares the JS grammar for our purposes
try:
    import tree_sitter_typescript as tsts
    _LANG_MODULES["typescript"] = tsts.language_typescript()
except Exception:
    _LANG_MODULES["typescript"] = _LANG_MODULES["javascript"]


def _get_parser(lang_name: str) -> Parser | None:
    raw = _LANG_MODULES.get(lang_name)
    if raw is None:
        return None
    lang = Language(raw)
    p = Parser(lang)
    return p


# Node types that represent top-level symbols worth chunking at.
#
# javascript / typescript:
#   lexical_declaration  – const/let NAME = <function>   (filtered below)
#   variable_declaration – var   NAME = <function>         (NEW)
#   expression_statement – exports.NAME = ... /           (NEW)
#                           module.exports = ...
#
# All three are conditionally accepted only when the assigned/exported value
# is (or wraps) a function.  See _is_symbol_node() for the exact filter.
_SYMBOL_NODE_TYPES = {
    "python":     {"function_definition", "class_definition", "decorated_definition"},
    "javascript": {
        "function_declaration",
        "class_declaration",
        "method_definition",
        "arrow_function",
        "lexical_declaration",       # const / let NAME = <function | wrapper>
        "variable_declaration",      # var   NAME = <function | wrapper>
        "expression_statement",      # exports.NAME = ... / module.exports = ...
    },
    "typescript": {
        "function_declaration",
        "class_declaration",
        "method_definition",
        "arrow_function",
        "lexical_declaration",
        "variable_declaration",
        "expression_statement",
    },
    "java":       {"method_declaration", "class_declaration", "constructor_declaration"},
    "cpp":        {"function_definition", "class_specifier"},
    "go":         {"function_declaration", "method_declaration", "type_declaration"},
    "rust":       {"function_item", "impl_item", "struct_item", "enum_item", "trait_item"},
}

# Value node types that qualify a lexical_declaration as a "function" symbol.
_FUNCTION_VALUE_TYPES = {
    "arrow_function",
    "function",
    "function_expression",
    "async_function_expression",
    "generator_function",
    "generator_function_expression",
}


def _is_function_value(node) -> bool:
    """
    Return True if *node* is, or recursively wraps, a function value.

    This handles the extremely common Express pattern where a middleware wrapper
    hides the arrow function from a direct type check:

        const getAssetById = asyncHandler(async (req, res) => { ... })
                             ^^^^^^^^^^^^^^ call_expression ^^^^^^^^^

    Without this helper, the old code checked only whether the direct child of
    variable_declarator was in _FUNCTION_VALUE_TYPES.  asyncHandler(...) is a
    call_expression, so it failed the check and the entire declaration was
    silently discarded → symbol_name="" in every resulting chunk.
    """
    if node.type in _FUNCTION_VALUE_TYPES:
        return True
    # Recurse one level into call_expression arguments.
    # Handles: asyncHandler(fn), middleware(asyncHandler(fn)), etc.
    if node.type == "call_expression":
        for child in node.children:
            if child.type == "arguments":
                for arg in child.children:
                    if _is_function_value(arg):
                        return True
    return False


def _is_symbol_node(node, lang_name: str) -> bool:
    """
    Return True if this node should be treated as a named symbol chunk.

    JS/TS conditional rules
    -----------------------
    lexical_declaration (const / let)
        Accept only when the assigned value is or wraps a function.
        Rejects: const MAX = 3, const prisma = require(...)

    variable_declaration (var)
        Same rule as lexical_declaration.

    expression_statement
        Accept only when it is an assignment whose:
          • left side  is a member_expression  (exports.X  or  module.exports)
          • right side is or wraps a function
        Rejects plain call statements, console.log, etc.
    """
    if node.type not in _SYMBOL_NODE_TYPES.get(lang_name, set()):
        return False

    if lang_name in ("javascript", "typescript"):

        # ── const / let NAME = <value> ─────────────────────────────────────
        if node.type == "lexical_declaration":
            for child in node.children:
                if child.type == "variable_declarator":
                    for sub in child.children:
                        if _is_function_value(sub):   # includes call_expression wrappers
                            return True
            return False

        # ── var NAME = <value> ──────────────────────────────────────────
        if node.type == "variable_declaration":
            for child in node.children:
                if child.type == "variable_declarator":
                    for sub in child.children:
                        if _is_function_value(sub):
                            return True
            return False

        # ── exports.NAME = <value>  /  module.exports = <value> ─────────
        if node.type == "expression_statement":
            for child in node.children:
                if child.type != "assignment_expression":
                    continue
                # Collect assignment parts, skipping the "=" operator token.
                parts = [c for c in child.children if c.type != "="]
                if len(parts) < 2:
                    continue
                left, right = parts[0], parts[-1]
                # Left must be a member_expression (exports.X or module.exports)
                if left.type == "member_expression" and _is_function_value(right):
                    return True
            return False

    return True


def _extract_name(node, source_bytes: bytes) -> str:
    """
    Pull a symbol name out of a node.

    Handles four structural patterns:

    1. Direct identifier child
           function_declaration, class_declaration, method_definition
           → first identifier child IS the name.

    2. variable_declarator pattern
           lexical_declaration / variable_declaration
             └─ variable_declarator
                  └─ identifier   ← this is the name
                  └─ = ...

    3. exports.NAME = <value>
           expression_statement → assignment_expression
             left  = member_expression  (object=exports, property=NAME)
             right = arrow/function/call_expression
           → return NAME (the property of the left member_expression).

    4. module.exports = function NAME() {} / asyncHandler(function NAME(){})
           expression_statement → assignment_expression
             left  = member_expression  (object=module, property=exports)
             right = function_expression with identifier NAME
           → return NAME from the right-side function identifier if present.
           → caller (walk) falls back to file stem if still empty.
    """
    # Pattern 1 — direct identifier child
    for child in node.children:
        if child.type in ("identifier", "name", "field_identifier"):
            return source_bytes[child.start_byte:child.end_byte].decode(
                "utf-8", errors="replace"
            )

    # Pattern 2 — variable_declarator
    for child in node.children:
        if child.type == "variable_declarator":
            for sub in child.children:
                if sub.type in ("identifier", "name", "field_identifier"):
                    return source_bytes[sub.start_byte:sub.end_byte].decode(
                        "utf-8", errors="replace"
                    )

    # Patterns 3 & 4 — expression_statement assignment
    for child in node.children:
        if child.type != "assignment_expression":
            continue
        parts = [c for c in child.children if c.type != "="]
        if len(parts) < 2:
            continue
        left, right = parts[0], parts[-1]

        if left.type != "member_expression":
            continue

        # Collect object name and property name from left member_expression.
        obj_name = prop_name = ""
        for m in left.children:
            if m.type == "identifier":
                obj_name = source_bytes[m.start_byte:m.end_byte].decode(
                    "utf-8", errors="replace"
                )
            elif m.type == "property_identifier":
                prop_name = source_bytes[m.start_byte:m.end_byte].decode(
                    "utf-8", errors="replace"
                )

        # Pattern 3: exports.getAssetById = ...
        #   object = "exports", property = "getAssetById"
        if obj_name == "exports" and prop_name:
            return prop_name

        # Pattern 4: module.exports = function getAssetById() {}
        #   property = "exports"; look for a named function on the right side.
        if obj_name == "module" and prop_name == "exports":
            name = _extract_fn_identifier(right, source_bytes)
            if name:
                return name
            # Fully anonymous (module.exports = async () => {}):  caller will
            # fall back to file_path.stem so the chunk is still named.

    return ""


def _extract_fn_identifier(node, source_bytes: bytes) -> str:
    """
    Search a function / arrow / call_expression node for an embedded identifier
    that acts as the function's name.

    Covers:
      function_expression  with a name:  function getAssetById(req, res) {}
      call_expression wrapping a named function: asyncHandler(function getName(){})
    """
    # Direct identifier child on a function_expression / function node.
    # IMPORTANT: Do NOT do this for call_expression — its first identifier child
    # is the callee (e.g. "asyncHandler"), not the function's own name.
    if node.type != "call_expression":
        for child in node.children:
            if child.type == "identifier":
                return source_bytes[child.start_byte:child.end_byte].decode(
                    "utf-8", errors="replace"
                )
    # Recurse into call_expression arguments looking for a named fn
    if node.type == "call_expression":
        for child in node.children:
            if child.type == "arguments":
                for arg in child.children:
                    name = _extract_fn_identifier(arg, source_bytes)
                    if name:
                        return name
    return ""


# Node types that represent containers whose children should be individually
# extracted as separate symbol chunks when the parent is too large.
# Leaf symbols (functions, methods) are sliced by line instead.
_CONTAINER_NODE_TYPES = {
    "class_declaration",
    "class_definition",
    "class_specifier",
    "impl_item",
    "decorated_definition",
}


def _split_large_chunk_by_lines(
    text: str,
    name: str,
    base_start_line: int,
    file_path: Path,
    lang: str,
) -> List[Dict[str, Any]]:
    """
    Slice an oversized single-symbol chunk into sliding line windows while
    PRESERVING the parent symbol name in every sub-chunk.

    This prevents the pattern:
        lexical_declaration (too large)
          └─ arrow_function          ← no identifier child → symbol_name=""
    from producing anonymous chunks, because we never recurse into the
    arrow_function; instead we window the original text with the
    already-resolved parent name (e.g. "getAssetById").
    """
    lines = text.splitlines()
    result: List[Dict[str, Any]] = []
    i = 0
    while i < len(lines):
        block: List[str] = []
        char_count = 0
        j = i
        while j < len(lines) and char_count + len(lines[j]) < MAX_CHUNK_CHARS:
            block.append(lines[j])
            char_count += len(lines[j]) + 1
            j += 1
        if not block:                          # single line wider than MAX_CHUNK_CHARS
            block = [lines[i][:MAX_CHUNK_CHARS]]
            j = i + 1
        result.append({
            "content":     "\n".join(block),
            "file":        str(file_path),
            "language":    lang,
            "symbol_name": name,              # ← parent name preserved
            "start_line":  base_start_line + i,
            "end_line":    base_start_line + j - 1,
        })
        i = max(j - CHUNK_OVERLAP_LINES, i + 1)
    return result


def _fallback_chunks(source: str, file_path: Path, lang: str) -> List[Dict[str, Any]]:
    """Line-based sliding window fallback."""
    lines = source.splitlines()
    chunks = []
    i = 0
    while i < len(lines):
        block = []
        char_count = 0
        j = i
        while j < len(lines) and char_count + len(lines[j]) < MAX_CHUNK_CHARS:
            block.append(lines[j])
            char_count += len(lines[j]) + 1
            j += 1
        if not block:
            j = i + 1
            # Truncate to avoid context window explosion on a single huge line
            block = [lines[i][:MAX_CHUNK_CHARS]]
        chunks.append({
            "content":     "\n".join(block),
            "file":        str(file_path),
            "language":    lang,
            "symbol_name": "",
            "start_line":  i + 1,
            "end_line":    j,
        })
        i = max(j - CHUNK_OVERLAP_LINES, i + 1)
    return chunks


def chunk_file(file_path: Path) -> List[Dict[str, Any]]:
    """
    Parse a source file and return a list of chunk dicts:
    {content, file, language, symbol_name, start_line, end_line}
    """
    lang_name = LANGUAGE_MAP.get(file_path.suffix, "")
    try:
        source = file_path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return []

    if not source.strip():
        return []

    parser = _get_parser(lang_name)
    if parser is None:
        return _fallback_chunks(source, file_path, lang_name)

    source_bytes = source.encode("utf-8")
    tree = parser.parse(source_bytes)

    chunks = []

    def walk(node, inherited_name: str = ""):
        """
        Recursively walk the AST.

        ``inherited_name`` carries a parent symbol's resolved name down to
        child nodes so that anonymous sub-nodes (e.g. arrow_function inside a
        lexical_declaration) never produce symbol_name="".
        """
        if _is_symbol_node(node, lang_name):
            text = source_bytes[node.start_byte:node.end_byte].decode("utf-8", errors="replace")
            # Prefer a name extracted from this node; fall back to parent's name.
            name = _extract_name(node, source_bytes) or inherited_name

            # Last-resort fallback for fully-anonymous module.exports assignments
            # (e.g. `module.exports = async (req, res) => {}`):  derive the
            # symbol name from the file stem so that deleteAsset.js →
            # symbol_name='deleteAsset' instead of ''.
            if not name and node.type == "expression_statement":
                name = file_path.stem

            start_line = node.start_point[0] + 1
            end_line   = node.end_point[0] + 1

            if len(text) > MAX_CHUNK_CHARS * 2:
                if node.type in _CONTAINER_NODE_TYPES:
                    # Class / impl block: decompose into individual member chunks
                    # so each method gets its own entry with the right name.
                    for child in node.children:
                        walk(child, inherited_name=name)
                else:
                    # Large leaf symbol (e.g. a 200-line function):
                    # slice into line windows, keeping the resolved name.
                    sub = _split_large_chunk_by_lines(
                        text, name, start_line, file_path, lang_name
                    )
                    chunks.extend(sub)
                return

            chunks.append({
                "content":     text,
                "file":        str(file_path),
                "language":    lang_name,
                "symbol_name": name,
                "start_line":  start_line,
                "end_line":    end_line,
            })
        else:
            # Not a named symbol — pass the inherited name forward so it
            # reaches anonymous nodes nested inside (e.g. arrow_function).
            for child in node.children:
                walk(child, inherited_name)

    walk(tree.root_node)

    # If AST found nothing (e.g. script-level code), fall back
    if not chunks:
        return _fallback_chunks(source, file_path, lang_name)

    return chunks