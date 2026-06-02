"""
The 5 agent tools. Each takes (query, intent_result, chunks) and yields
streamed text tokens via an async generator.
Also exports the top-level dispatch() function used by main.py.
"""
import json
import logging
import time
import asyncio
from functools import partial
from typing import AsyncGenerator, List, Dict, Any
import httpx

from config import OLLAMA_BASE_URL, OLLAMA_LLM_MODEL, TOP_K
from vectorstore.chroma import (
    query as chroma_query,
    query_by_symbol,
    query_by_file_pattern,
    get_repo_root,
)
from ingestion.embedder import embed_query

logger = logging.getLogger(__name__)

# ── Shared streaming helper ───────────────────────────────────────────────────

async def _stream_llm(system: str, user: str) -> AsyncGenerator[str, None]:
    """Yield text tokens from Ollama streaming chat."""
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream(
                "POST",
                f"{OLLAMA_BASE_URL}/api/chat",
                json={
                    "model": OLLAMA_LLM_MODEL,
                    "stream": True,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user",   "content": user},
                    ],
                    "options": {"temperature": 0.2},
                },
            ) as resp:
                resp.raise_for_status()

                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    try:
                        data = json.loads(line)
                        token = data.get("message", {}).get("content", "")
                        if token:
                            yield token
                        if data.get("done"):
                            break
                    except json.JSONDecodeError:
                        continue

    except asyncio.CancelledError:
        logger.info("[tools] Stream cancelled by client disconnect")
        raise
    except Exception as e:
        logger.error(f"[tools] Ollama stream error: {e}", exc_info=True)
        raise


def _format_chunks(chunks: List[Dict[str, Any]]) -> str:
    parts = []
    for i, c in enumerate(chunks, 1):
        header = f"[{i}] {c['file']} lines {c['start_line']}-{c['end_line']}"
        if c.get("symbol_name"):
            header += f" ({c['symbol_name']})"
        parts.append(f"{header}\n```{c.get('language','')}\n{c['content']}\n```")
    return "\n\n".join(parts)


def _deduplicate_chunks(chunks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Remove duplicate chunks (same file + start_line), keeping highest score."""
    seen: Dict[str, Dict[str, Any]] = {}
    for c in chunks:
        key = f"{c['file']}:{c['start_line']}"
        if key not in seen or c["score"] > seen[key]["score"]:
            seen[key] = c
    return sorted(seen.values(), key=lambda x: x["score"], reverse=True)


# ── Retrieval layer ───────────────────────────────────────────────────────────

async def _retrieve(
    query_text: str,
    target: str,
    intent: str,
    repo_id: str,
    n_results: int = TOP_K,
) -> List[Dict[str, Any]]:
    """
    Intent-aware retrieval strategy:

    find_implementation / explain_symbol
        1. Exact metadata symbol lookup (4 passes: exact, lower, file-path, content)
        2. SHORT-CIRCUIT: if exact lookup returns score >= 0.85, skip vector search.
           This makes exact lookups like 'Where is getAssetById implemented?'
           near-instant — no embedding call needed.
        3. Fallback vector search (only when exact lookup misses or scores < 0.85)

    generate_from_pattern
        1. Exact symbol lookup for the target (the pattern to mimic)
        2. File-pattern search: route files + controller files (no embedding)
        3. Multi-angle vector searches (parallel) for additional context

    repository_overview
        No retrieval — handled entirely by filesystem walk in repository_overview().

    Everything else
        Plain vector search on the raw query.
    """
    loop = asyncio.get_running_loop()
    t0 = time.time()
    all_chunks: List[Dict[str, Any]] = []

    if intent in ("find_implementation", "explain_symbol") and target:
        # --- Primary: exact metadata lookup ---
        t_sym = time.time()
        exact_hits = await loop.run_in_executor(
            None, partial(query_by_symbol, target, repo_id, n_results)
        )
        logger.info(
            f"[tools] Symbol lookup '{target}': {len(exact_hits)} hits "
            f"in {time.time() - t_sym:.3f}s"
        )

        if exact_hits:
            all_chunks.extend(exact_hits)
            best_score = max(h["score"] for h in exact_hits)
            if best_score >= 0.85:
                # High-quality exact or file-path match found — skip vector search.
                # Saves ~4–5 s of embedding + Chroma query time.
                logger.info(
                    f"[tools] Exact lookup hit (score={best_score:.2f}) — "
                    f"skipping vector search for intent='{intent}' target='{target}'"
                )
                deduped = _deduplicate_chunks(all_chunks)[:n_results]
                logger.info(
                    f"[tools] Retrieval complete (exact-only) — "
                    f"{len(deduped)} chunks in {time.time() - t0:.3f}s"
                )
                return deduped

        # --- Fallback: vector search (exact lookup scored < 0.85 or returned nothing) ---
        augmented_query = f"{target} {query_text}" if target else query_text
        t_emb = time.time()
        q_emb = await loop.run_in_executor(None, embed_query, augmented_query)
        logger.info(f"[tools] Embedding computed in {time.time() - t_emb:.3f}s")

        t_vec = time.time()
        vector_hits = await loop.run_in_executor(
            None, partial(chroma_query, q_emb, repo_id=repo_id, n_results=n_results)
        )
        logger.info(
            f"[tools] Vector search: {len(vector_hits)} hits "
            f"in {time.time() - t_vec:.3f}s"
        )
        all_chunks.extend(vector_hits)

    elif intent == "generate_from_pattern" and target:
        # --- Step 1: Exact symbol lookup for the pattern symbol ---
        # This gets the actual implementation to mimic (e.g. getAssetById)
        # without an embedding call, reducing latency and improving precision.
        t_sym = time.time()
        exact_hits = await loop.run_in_executor(
            None, partial(query_by_symbol, target, repo_id, n_results)
        )
        logger.info(
            f"[tools] generate_from_pattern: exact lookup '{target}': "
            f"{len(exact_hits)} hits in {time.time() - t_sym:.3f}s"
        )
        all_chunks.extend(exact_hits)

        # --- Step 2: File-pattern search for structural context ---
        # Retrieve route files and controller files directly by path keyword,
        # no embedding needed.  These give the LLM naming convention + ORM context.
        t_fp = time.time()
        route_hits = await loop.run_in_executor(
            None, partial(query_by_file_pattern, "route", repo_id, TOP_K)
        )
        ctrl_hits = await loop.run_in_executor(
            None, partial(query_by_file_pattern, "controller", repo_id, TOP_K)
        )
        all_chunks.extend(route_hits)
        all_chunks.extend(ctrl_hits)
        logger.info(
            f"[tools] generate_from_pattern: file-pattern search: "
            f"{len(route_hits)} route + {len(ctrl_hits)} controller hits "
            f"in {time.time() - t_fp:.3f}s"
        )

        # --- Step 3: Multi-angle vector searches for broader context ---
        queries = [
            f"{target} route handler definition",
            f"{target} controller implementation function",
            "router get post middleware asyncHandler pattern",
        ]

        async def _single_search(q: str) -> List[Dict[str, Any]]:
            t_e = time.time()
            emb = await loop.run_in_executor(None, embed_query, q)
            logger.debug(f"[tools] Embed '{q[:50]}' in {time.time()-t_e:.3f}s")
            t_s = time.time()
            hits = await loop.run_in_executor(
                None, partial(chroma_query, emb, repo_id=repo_id, n_results=TOP_K)
            )
            logger.debug(
                f"[tools] Search '{q[:50]}' → {len(hits)} hits "
                f"in {time.time()-t_s:.3f}s"
            )
            return hits

        results = await asyncio.gather(*[_single_search(q) for q in queries])
        all_chunks.extend([chunk for batch in results for chunk in batch])
        logger.info(
            f"[tools] generate_from_pattern multi-query: "
            f"{sum(len(b) for b in results)} raw hits across {len(queries)} queries"
        )

    else:
        # Default: plain vector search on the original query
        t_emb = time.time()
        q_emb = await loop.run_in_executor(None, embed_query, query_text)
        logger.info(f"[tools] Embedding computed in {time.time() - t_emb:.3f}s")

        t_vec = time.time()
        all_chunks = await loop.run_in_executor(
            None, partial(chroma_query, q_emb, repo_id=repo_id, n_results=n_results)
        )
        logger.info(
            f"[tools] Vector search: {len(all_chunks)} hits "
            f"in {time.time() - t_vec:.3f}s"
        )

    deduped = _deduplicate_chunks(all_chunks)[:n_results]
    logger.info(
        f"[tools] Retrieval complete — intent='{intent}' target='{target}' "
        f"→ {len(deduped)} deduplicated chunks in {time.time() - t0:.3f}s total"
    )
    return deduped


# ── Tool: explain_symbol ──────────────────────────────────────────────────────

EXPLAIN_SYSTEM = """You are an expert code explainer.
The user will ask about a specific function, class, or code block.
You will be given relevant code chunks from a real codebase.
Explain the code in detail: purpose, parameters, return values, side effects, and any non-obvious logic.
Use the file/line citations provided. Be thorough but concise."""

async def explain_symbol(
    query: str, target: str, chunks: List[Dict[str, Any]]
) -> AsyncGenerator[str, None]:
    context = _format_chunks(chunks)
    user_msg = f"Query: {query}\nTarget symbol: {target}\n\nRelevant code:\n{context}"
    async for token in _stream_llm(EXPLAIN_SYSTEM, user_msg):
        yield token


# ── Tool: find_implementation ─────────────────────────────────────────────────

FIND_SYSTEM = """You are a codebase navigator.
Given a user's question about where something is implemented, and a set of retrieved code chunks,
identify exactly which file(s) and line number(s) contain the implementation.
List each location clearly: file path, line range, symbol name, and a one-sentence description.
If multiple relevant locations exist, list all of them.
Prefer chunks marked with a high score or exact symbol match."""

async def find_implementation(
    query: str, target: str, chunks: List[Dict[str, Any]]
) -> AsyncGenerator[str, None]:
    context = _format_chunks(chunks)
    user_msg = f"Query: {query}\nLooking for: {target}\n\nRetrieved chunks:\n{context}"
    async for token in _stream_llm(FIND_SYSTEM, user_msg):
        yield token


# ── Tool: suggest_edit ────────────────────────────────────────────────────────

SUGGEST_SYSTEM = """You are a senior code reviewer and refactoring expert.
Given a user's request to improve or fix code, and the relevant code chunks from a real codebase,
provide specific, actionable suggestions.
Format your response as:
1. Issues identified (bullet list)
2. Suggested improved code (full rewrite of the function/class, in a code block)
3. Explanation of changes made

Be concrete — show actual code, not vague advice."""

async def suggest_edit(
    query: str, target: str, extra: str, chunks: List[Dict[str, Any]]
) -> AsyncGenerator[str, None]:
    context = _format_chunks(chunks)
    user_msg = f"Request: {query}\nTarget: {target}\nAdditional context: {extra}\n\nCurrent code:\n{context}"
    async for token in _stream_llm(SUGGEST_SYSTEM, user_msg):
        yield token


# ── Tool: generate_from_pattern ───────────────────────────────────────────────

GENERATE_SYSTEM = """You are an expert code generator for an existing codebase.
You will be given actual code examples from the repository as patterns to follow.

STEP 1 — ANALYSE THE PATTERNS (internal analysis, do NOT print this section):
Before writing any code, identify the following from the provided examples:
  a) Function style     — `function foo()` declaration OR `const foo = async (req, res) => {}`
  b) ORM / DB client   — e.g. `prisma.model.findFirst` / `mongoose.find` / raw `db.query`
  c) Error handling    — `asyncHandler(...)` wrapper / `try { } catch(e) { next(e) }` / `.catch(next)`
  d) Import style      — `require(...)` / ES `import` / named vs default exports
  e) Response format   — `res.json({...})` / `res.status(200).json({...})` / response shape keys
  f) Naming convention — camelCase verb+noun? prefixes? file-per-function or grouped?

STEP 2 — GENERATE CODE:
Generate new code that:
1. Uses EXACTLY the same function/arrow style identified in Step 1.
2. Uses EXACTLY the same ORM methods and client identified in Step 1.
3. Uses EXACTLY the same error handling wrapper identified in Step 1.
4. Uses EXACTLY the same import/export style identified in Step 1.
5. Produces responses in EXACTLY the same shape/format identified in Step 1.
6. Follows the EXACT naming convention of the codebase.
7. Fulfils the user's specific request.

Output format:
```<language>
<generated code here>
```

Patterns followed (brief bullet list of what you matched from the examples):
- <pattern 1>
- <pattern 2>
...

Do NOT produce generic Express/FastAPI/Django boilerplate.
The output MUST be indistinguishable from existing code in this repository."""

async def generate_from_pattern(
    query: str, target: str, extra: str, chunks: List[Dict[str, Any]]
) -> AsyncGenerator[str, None]:
    context = _format_chunks(chunks)
    user_msg = (
        f"Request: {query}\n"
        f"Pattern to follow from the codebase: {target}\n"
        f"What to generate: {extra or query}\n\n"
        f"=== EXISTING CODEBASE PATTERNS — mirror these EXACTLY ===\n"
        f"{context}\n"
        f"=== END PATTERNS ===\n\n"
        f"Now generate the new code. Follow EVERY pattern shown above — "
        f"style, ORM, error handling, imports, response format, naming."
    )
    async for token in _stream_llm(GENERATE_SYSTEM, user_msg):
        yield token


# ── Tool: general_qa ─────────────────────────────────────────────────────────

GENERAL_SYSTEM = """You are a helpful codebase assistant.
Answer the user's question using the retrieved code chunks as context.
Be specific, cite file names and line numbers where relevant."""

async def general_qa(
    query: str, chunks: List[Dict[str, Any]]
) -> AsyncGenerator[str, None]:
    context = _format_chunks(chunks)
    user_msg = f"Question: {query}\n\nRelevant code:\n{context}"
    async for token in _stream_llm(GENERAL_SYSTEM, user_msg):
        yield token


# ── Tool: repository_overview ────────────────────────────────────────────────

OVERVIEW_SYSTEM = """You are a codebase structure analyst.
You are given the directory tree and a categorised file list from a real repository.
Answer the user's question about the project structure concisely and accurately.
Use the EXACT file paths from the provided data. Format lists with bullet points or tables.
Do not invent files or directories that are not in the data."""


from pathlib import Path as _Path


def _build_repo_tree(root: _Path, max_depth: int = 4, max_entries: int = 300) -> str:
    """
    Build a compact directory tree string from the filesystem.
    Skips hidden directories, node_modules, __pycache__, .git, venv, etc.
    """
    SKIP_DIRS = {
        ".git", "node_modules", "__pycache__", ".next", "dist", "build",
        "venv", ".venv", "env", "coverage", ".pytest_cache",
    }
    lines: List[str] = []
    entry_count = 0

    def _walk(path: _Path, prefix: str, depth: int):
        nonlocal entry_count
        if depth > max_depth or entry_count >= max_entries:
            return
        try:
            entries = sorted(
                path.iterdir(),
                key=lambda p: (p.is_file(), p.name.lower()),
            )
        except PermissionError:
            return

        for i, entry in enumerate(entries):
            if entry_count >= max_entries:
                lines.append(f"{prefix}... (truncated)")
                return
            if entry.name.startswith(".") and entry.name not in (".env",):
                continue
            if entry.is_dir() and entry.name in SKIP_DIRS:
                continue
            connector = "\u2514\u2500\u2500 " if i == len(entries) - 1 else "\u251c\u2500\u2500 "
            lines.append(f"{prefix}{connector}{entry.name}{'/' if entry.is_dir() else ''}")
            entry_count += 1
            if entry.is_dir():
                extension = "    " if i == len(entries) - 1 else "\u2502   "
                _walk(entry, prefix + extension, depth + 1)

    lines.append(f"{root.name}/")
    _walk(root, "", 1)
    return "\n".join(lines)


def _categorize_repo_files(root: _Path) -> str:
    """
    Walk the repo and bucket source files by directory keyword.
    Returns a human-readable summary grouped by category.
    """
    from config import LANGUAGE_MAP

    CATEGORY_KEYWORDS = [
        ("controllers", "controller"),
        ("routes",      "route"),
        ("models",      "model"),
        ("middleware",  "middleware"),
        ("services",    "service"),
        ("utils",       "util"),
        ("config",      "config"),
        ("tests",       "test"),
    ]
    SKIP_DIRS = {
        ".git", "node_modules", "__pycache__", ".next", "dist", "build",
        "venv", ".venv", "env", "coverage", ".pytest_cache",
    }

    buckets: Dict[str, List[str]] = {k: [] for k, _ in CATEGORY_KEYWORDS}
    buckets["other"] = []
    total = 0

    for fp in root.rglob("*"):
        if not fp.is_file():
            continue
        if fp.suffix not in LANGUAGE_MAP:
            continue
        parts_lower = {p.lower() for p in fp.relative_to(root).parts}
        if parts_lower & SKIP_DIRS:
            continue
        rel = str(fp.relative_to(root)).replace("\\", "/")
        total += 1
        matched = False
        rel_lower = rel.lower()
        for bucket_name, keyword in CATEGORY_KEYWORDS:
            if keyword in rel_lower:
                buckets[bucket_name].append(rel)
                matched = True
                break
        if not matched:
            buckets["other"].append(rel)

    lines = [f"Total source files: {total}\n"]
    for bucket_name, files in buckets.items():
        if not files:
            continue
        lines.append(f"{bucket_name.capitalize()} ({len(files)} files):")
        for f in sorted(files)[:40]:
            lines.append(f"  {f}")
        if len(files) > 40:
            lines.append(f"  ... and {len(files)-40} more")
        lines.append("")
    return "\n".join(lines)


async def repository_overview(
    query: str,
    repo_id: str,
) -> AsyncGenerator[str, None]:
    """
    Improvement 2: Answer structural questions (file tree, controller list, etc.)
    using direct filesystem data — no embeddings, no vector search.

    Requires that the repo was ingested (so repo_root is stored in the registry).
    If the path is missing, falls back with an actionable message.
    """
    repo_root_str = get_repo_root(repo_id)

    if not repo_root_str:
        yield (
            "Repository filesystem path is not available for this repo.  "
            "**Please re-ingest** the repository to enable structural queries "
            "(`POST /ingest`).  After re-ingestion, `What files exist?` and "
            "`List controllers` will work instantly without embeddings."
        )
        return

    repo_root = _Path(repo_root_str)
    if not repo_root.exists():
        yield (
            f"Repository at `{repo_root_str}` no longer exists on disk.  "
            "Please re-ingest to rebuild the index."
        )
        return

    tree = _build_repo_tree(repo_root)
    categories = _categorize_repo_files(repo_root)

    context = (
        f"Repository: {repo_root.name}  (local path: {repo_root_str})\n\n"
        f"=== DIRECTORY TREE ===\n{tree}\n\n"
        f"=== FILES BY CATEGORY ===\n{categories}"
    )

    user_msg = f"Question: {query}\n\n{context}"
    async for token in _stream_llm(OVERVIEW_SYSTEM, user_msg):
        yield token


# ── Main dispatch ─────────────────────────────────────────────────────────────

async def dispatch(
    query: str,
    intent_result: Dict[str, Any],
    repo_id: str,
) -> AsyncGenerator[dict, None]:
    """
    1. repository_overview: bypass retrieval; answer from filesystem directly
    2. All other intents: retrieve chunks, yield citations, stream LLM response
    """
    intent = intent_result.get("intent", "general_qa")
    target = intent_result.get("target", "")
    extra  = intent_result.get("extra", "")

    logger.info(f"[tools] dispatch intent='{intent}' target='{target}' repo='{repo_id}'")

    # ── repository_overview: no retrieval, no citations ───────────────────────
    if intent == "repository_overview":
        yield {"type": "intent", "data": intent}
        t_ov = time.time()
        token_count = 0
        async for token in repository_overview(query, repo_id):
            token_count += 1
            yield {"type": "token", "data": token}
        logger.info(
            f"[tools] repository_overview done: {token_count} tokens "
            f"in {time.time() - t_ov:.3f}s"
        )
        yield {"type": "done", "data": ""}
        return

    # ── All other intents: intent-aware retrieval then LLM stream ─────────
    t_retrieve = time.time()
    chunks = await _retrieve(
        query_text=query,
        target=target,
        intent=intent,
        repo_id=repo_id,
        n_results=TOP_K,
    )
    logger.info(
        f"[tools] dispatch retrieval done: {len(chunks)} chunks "
        f"in {time.time() - t_retrieve:.3f}s"
    )

    # Yield intent so the frontend can display it
    yield {"type": "intent", "data": intent}

    # Yield citations
    yield {
        "type": "citations",
        "data": [
            {
                "file":        c["file"],
                "start_line":  c["start_line"],
                "end_line":    c["end_line"],
                "symbol_name": c["symbol_name"],
                "score":       c["score"],
                "language":    c["language"],
                "content":     c["content"],
            }
            for c in chunks
        ],
    }

    # Stream LLM response
    t_llm = time.time()
    if intent == "explain_symbol":
        gen = explain_symbol(query, target, chunks)
    elif intent == "find_implementation":
        gen = find_implementation(query, target, chunks)
    elif intent == "suggest_edit":
        gen = suggest_edit(query, target, extra, chunks)
    elif intent == "generate_from_pattern":
        gen = generate_from_pattern(query, target, extra, chunks)
    else:
        gen = general_qa(query, chunks)

    token_count = 0
    async for token in gen:
        token_count += 1
        yield {"type": "token", "data": token}

    logger.info(
        f"[tools] LLM stream done: {token_count} tokens "
        f"in {time.time() - t_llm:.3f}s"
    )
    yield {"type": "done", "data": ""}