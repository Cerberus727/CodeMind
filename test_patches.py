"""Quick unit tests for the patched modules."""
import sys
import tempfile
import pathlib

sys.path.insert(0, "backend")

# ── Test 1: BUG-08 — Fence stripper ──────────────────────────────────────────
from agent.router import _strip_markdown_fences

cases = [
    ("plain json no fence",   '{"a":1}',              '{"a":1}'),
    ("backtick json fence",   '```json\n{"a":1}\n```', '{"a":1}'),
    ("backtick JSON caps",    '```JSON\n{"a":1}\n```', '{"a":1}'),
    ("bare backticks",        '```\n{"a":1}\n```',     '{"a":1}'),
]

print("=== BUG-08: Fence stripper ===")
for name, inp, expected in cases:
    result = _strip_markdown_fences(inp)
    ok = "PASS" if result == expected else f"FAIL got={repr(result)}"
    print(f"  [{ok}] {name}")

# ── Test 2: BUG-01 + BUG-02 — JS symbol extraction ───────────────────────────
from ingestion.parser import chunk_file

test_js = """\
const MAX_RETRIES = 3;
const BASE_URL = 'http://example.com';

const getAssetById = async (req, res) => {
  const { id } = req.params;
  return res.json({ id });
};

function getLocations(req, res) {
  return res.json([]);
}
"""

print()
print("=== BUG-01 + BUG-02: JS symbol extraction ===")

with tempfile.NamedTemporaryFile(suffix=".js", mode="w", delete=False, encoding="utf-8") as f:
    f.write(test_js)
    tmp = pathlib.Path(f.name)

chunks = chunk_file(tmp)
print(f"  Total chunks: {len(chunks)}")
for c in chunks:
    print(f"  symbol={repr(c['symbol_name']):<25} start={c['start_line']:<4} preview={repr(c['content'][:50])}")

symbols = [c["symbol_name"] for c in chunks]

assert "getAssetById" in symbols, f"FAIL: getAssetById not in {symbols}"
assert "getLocations" in symbols, f"FAIL: getLocations not in {symbols}"

const_leaked = [c for c in chunks if c["symbol_name"] in ("MAX_RETRIES", "BASE_URL")]
assert not const_leaked, f"FAIL: plain const chunks leaked: {const_leaked}"

print("  PASS: Arrow function name extracted, plain consts filtered out, regular function found")

tmp.unlink()

# ── Test 3: BUG-07 — Clone dir collision safety ───────────────────────────────
from ingestion.loader import _clone_dir_name

print()
print("=== BUG-07: Clone dir collision safety ===")
a = _clone_dir_name("https://github.com/acme/api.git")
b = _clone_dir_name("https://github.com/other/api.git")
print(f"  acme/api  -> {a}")
print(f"  other/api -> {b}")
assert a != b, "FAIL: different repos produce same clone dir!"
assert a.startswith("api-"), f"FAIL: expected 'api-...' prefix, got {a}"
print("  PASS: Different orgs with same repo name get different clone dirs")

print()
print("All tests passed!")
