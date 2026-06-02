"""
ChromaDB wrapper.
Uses a single collection keyed by (repo_id + file + symbol).
Supports full repo wipe + re-ingest, and similarity search with metadata filters.
"""
import hashlib
import json
import logging
import threading
from pathlib import Path
from typing import List, Dict, Any, Optional
import chromadb
from chromadb.config import Settings

from config import CHROMA_PERSIST_DIR, CHROMA_COLLECTION_NAME, TOP_K

logger = logging.getLogger(__name__)

_client: Optional[chromadb.PersistentClient] = None
_collection = None
_client_lock = threading.Lock()

# ── Lightweight repo registry (sidecar JSON) ──────────────────────────────────
# BUG-06 FIX: avoid fetching ALL metadata just to list repo IDs.
_REGISTRY_PATH = Path(CHROMA_PERSIST_DIR) / "repo_registry.json"
_registry_lock = threading.Lock()


def _load_registry() -> Dict[str, Any]:
    """Load the repo registry from disk."""
    try:
        if _REGISTRY_PATH.exists():
            return json.loads(_REGISTRY_PATH.read_text(encoding="utf-8"))
    except Exception:
        pass
    return {}


def _save_registry(registry: Dict[str, Any]) -> None:
    """Persist the repo registry to disk."""
    try:
        _REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
        _REGISTRY_PATH.write_text(json.dumps(registry, indent=2), encoding="utf-8")
    except Exception as e:
        logger.warning(f"[chroma] Failed to save repo registry: {e}")


def _register_repo(repo_id: str) -> None:
    with _registry_lock:
        registry = _load_registry()
        if repo_id not in registry:
            registry[repo_id] = {}
            _save_registry(registry)


def _unregister_repo(repo_id: str) -> None:
    with _registry_lock:
        registry = _load_registry()
        registry.pop(repo_id, None)
        _save_registry(registry)


def update_repo_metadata(repo_id: str, **kwargs) -> None:
    """
    Merge arbitrary metadata fields into the registry entry for repo_id.
    Called by main.py after ingestion to store repo_root, source URL, etc.
    Thread-safe; creates the entry if it does not yet exist.
    """
    with _registry_lock:
        registry = _load_registry()
        if repo_id not in registry:
            registry[repo_id] = {}
        registry[repo_id].update(kwargs)
        _save_registry(registry)


def get_repo_root(repo_id: str) -> str:
    """
    Return the local filesystem path stored for repo_id, or '' if unknown.
    Used by the repository_overview tool to answer structural questions
    without embeddings.
    """
    with _registry_lock:
        registry = _load_registry()
    return registry.get(repo_id, {}).get("repo_root", "")


# ── Collection accessor ───────────────────────────────────────────────────────

def _get_collection():
    global _client, _collection
    if _collection is None:
        with _client_lock:
            if _collection is None:
                _client = chromadb.PersistentClient(
                    path=CHROMA_PERSIST_DIR,
                    settings=Settings(anonymized_telemetry=False),
                )
                _collection = _client.get_or_create_collection(
                    name=CHROMA_COLLECTION_NAME,
                    metadata={"hnsw:space": "cosine"},
                )
    return _collection


# ── Write operations ──────────────────────────────────────────────────────────

def upsert_chunks(chunks: List[Dict[str, Any]], embeddings: List[List[float]], repo_id: str):
    col = _get_collection()
    ids, docs, metas, embeds = [], [], [], []
    for chunk, emb in zip(chunks, embeddings):
        # Hash content to ensure determinism and handle multiple identical symbols in a file
        content_hash = hashlib.md5(chunk["content"].encode()).hexdigest()[:8]
        uid = hashlib.md5(
            f"{repo_id}:{chunk['file']}:{chunk['start_line']}:{chunk['symbol_name']}:{content_hash}".encode()
        ).hexdigest()
        ids.append(uid)
        docs.append(chunk["content"])
        metas.append({
            "repo_id":     repo_id,
            "file":        chunk["file"],
            "language":    chunk["language"],
            "symbol_name": chunk["symbol_name"],
            "start_line":  chunk["start_line"],
            "end_line":    chunk["end_line"],
        })
        embeds.append(emb)

    # Chroma upsert in batches of 500
    batch_size = 500
    for i in range(0, len(ids), batch_size):
        col.upsert(
            ids=ids[i : i + batch_size],
            documents=docs[i : i + batch_size],
            metadatas=metas[i : i + batch_size],
            embeddings=embeds[i : i + batch_size],
        )

    _register_repo(repo_id)


def delete_repo(repo_id: str):
    col = _get_collection()
    col.delete(where={"repo_id": repo_id})
    _unregister_repo(repo_id)
    logger.info(f"[chroma] Deleted all chunks for repo_id={repo_id}")


# ── Read operations ───────────────────────────────────────────────────────────

def query(
    embedding: List[float],
    repo_id: Optional[str] = None,
    n_results: int = TOP_K,
) -> List[Dict[str, Any]]:
    """Standard vector similarity search."""
    col = _get_collection()
    where = {"repo_id": repo_id} if repo_id else None
    try:
        results = col.query(
            query_embeddings=[embedding],
            n_results=n_results,
            where=where,
            include=["documents", "metadatas", "distances"],
        )
    except Exception as e:
        logger.error(f"[chroma] query() failed: {e}")
        return []

    hits = []
    for doc, meta, dist in zip(
        results["documents"][0],
        results["metadatas"][0],
        results["distances"][0],
    ):
        hits.append({
            "content":     doc,
            "file":        meta.get("file", ""),
            "language":    meta.get("language", ""),
            "symbol_name": meta.get("symbol_name", ""),
            "start_line":  meta.get("start_line", 0),
            "end_line":    meta.get("end_line", 0),
            "score":       round(1 - dist, 4),   # cosine similarity
        })
    return hits


def query_by_symbol(
    symbol_name: str,
    repo_id: Optional[str] = None,
    n_results: int = TOP_K,
) -> List[Dict[str, Any]]:
    """
    BUG-04 FIX: Exact metadata lookup by symbol_name.
    Primary retrieval path for find_implementation and explain_symbol.

    Chroma does not support substring 'LIKE' filters, so we do:
    1. Exact match on symbol_name (fastest)
    2. If no results, fall back to file-path keyword scan (via get + Python filter)
    """
    col = _get_collection()
    base_where: Dict[str, Any] = {"repo_id": repo_id} if repo_id else {}

    hits = []

    # --- Pass 1: exact symbol_name match ---
    where_exact = {**base_where, "symbol_name": symbol_name}
    try:
        result = col.get(
            where=where_exact,
            include=["documents", "metadatas"],
            limit=n_results,
        )
        for doc, meta in zip(result["documents"], result["metadatas"]):
            hits.append(_meta_to_hit(doc, meta, score=1.0))
    except Exception as e:
        logger.warning(f"[chroma] query_by_symbol exact failed: {e}")

    if hits:
        logger.info(f"[chroma] Exact symbol match: {len(hits)} hits for '{symbol_name}'")
        return hits[:n_results]

    # --- Pass 2: case-insensitive symbol_name match ---
    # Chroma doesn't support case-insensitive filters natively;
    # try lowercase version of the symbol.
    where_lower = {**base_where, "symbol_name": symbol_name.lower()}
    try:
        result = col.get(
            where=where_lower,
            include=["documents", "metadatas"],
            limit=n_results,
        )
        for doc, meta in zip(result["documents"], result["metadatas"]):
            hits.append(_meta_to_hit(doc, meta, score=0.95))
    except Exception:
        pass

    if hits:
        logger.info(f"[chroma] Case-insensitive symbol match: {len(hits)} hits for '{symbol_name}'")
        return hits[:n_results]

    # --- Pass 3: file path substring scan (Python-side filtering) ---
    # Retrieve all chunks for the repo (metadata only) and filter where
    # the file path contains the symbol name (case-insensitive).
    # Only do this for repos with reasonable chunk counts.
    try:
        result = col.get(
            where=base_where if base_where else None,
            include=["documents", "metadatas"],
            limit=5000,  # safety cap
        )
        token = symbol_name.lower()
        for doc, meta in zip(result["documents"], result["metadatas"]):
            file_path = meta.get("file", "").lower()
            if token in file_path:
                hits.append(_meta_to_hit(doc, meta, score=0.85))
        if hits:
            logger.info(f"[chroma] File-path substring match: {len(hits)} hits for '{symbol_name}'")
            return hits[:n_results]
    except Exception as e:
        logger.warning(f"[chroma] query_by_symbol file-path scan failed: {e}")

    # --- Pass 4: document content substring search ---
    # Last resort: scan actual chunk text for the symbol name.
    # This fires when:
    #   • symbol_name metadata is "" (large-function split residue, now fixed
    #     in parser.py, but old ingestions may still have this)
    #   • file path does not contain the token (symbol is inside a shared file)
    # Chunks where the token appears in the opening lines score higher
    # (more likely to be the definition than a call-site).
    try:
        result = col.get(
            where=base_where if base_where else None,
            include=["documents", "metadatas"],
            limit=5000,
        )
        token = symbol_name.lower()
        raw_hits: List[Dict[str, Any]] = []
        for doc, meta in zip(result["documents"], result["metadatas"]):
            if token in doc.lower():
                # Boost score if token is prominent in the first ~300 chars
                # (definition site) vs buried deeper (call site).
                score = 0.80 if token in doc[:300].lower() else 0.65
                raw_hits.append(_meta_to_hit(doc, meta, score=score))
        if raw_hits:
            raw_hits.sort(key=lambda x: x["score"], reverse=True)
            logger.info(
                f"[chroma] Content substring match: {len(raw_hits)} hits "
                f"for '{symbol_name}' (best score {raw_hits[0]['score']})"
            )
            return raw_hits[:n_results]
    except Exception as e:
        logger.warning(f"[chroma] query_by_symbol content-scan failed: {e}")

    logger.info(f"[chroma] No exact/file matches found for '{symbol_name}', caller should vector-search")
    return []


def _meta_to_hit(doc: str, meta: dict, score: float) -> Dict[str, Any]:
    return {
        "content":     doc,
        "file":        meta.get("file", ""),
        "language":    meta.get("language", ""),
        "symbol_name": meta.get("symbol_name", ""),
        "start_line":  meta.get("start_line", 0),
        "end_line":    meta.get("end_line", 0),
        "score":       score,
    }


def list_repos() -> List[str]:
    """BUG-06 FIX: Read from lightweight registry instead of scanning all metadata."""
    with _registry_lock:
        registry = _load_registry()
    return sorted(registry.keys())


def collection_stats(repo_id: Optional[str] = None) -> Dict[str, Any]:
    col = _get_collection()
    if repo_id:
        results = col.get(where={"repo_id": repo_id}, include=["metadatas"])
        return {"repo_id": repo_id, "chunk_count": len(results["ids"])}
    return {"total_chunks": col.count()}


def query_by_file_pattern(
    pattern: str,
    repo_id: Optional[str] = None,
    n_results: int = TOP_K,
) -> List[Dict[str, Any]]:
    """
    Return up to n_results chunks whose file path contains `pattern`
    (case-insensitive, Python-side filter).

    Used by generate_from_pattern to pull in route files, controller files,
    or middleware files directly — without spending an embedding call.
    Examples:  pattern='route', pattern='controller', pattern='middleware'
    """
    col = _get_collection()
    base_where: Dict[str, Any] = {"repo_id": repo_id} if repo_id else {}
    try:
        result = col.get(
            where=base_where if base_where else None,
            include=["documents", "metadatas"],
            limit=5000,
        )
        token = pattern.lower()
        hits: List[Dict[str, Any]] = []
        seen: set = set()
        for doc, meta in zip(result["documents"], result["metadatas"]):
            fp = meta.get("file", "").lower()
            if token in fp:
                key = f"{meta.get('file')}:{meta.get('start_line')}"
                if key not in seen:
                    seen.add(key)
                    hits.append(_meta_to_hit(doc, meta, score=0.90))
        logger.info(
            f"[chroma] file-pattern '{pattern}': {len(hits)} hits for repo={repo_id}"
        )
        return hits[:n_results]
    except Exception as e:
        logger.warning(f"[chroma] query_by_file_pattern('{pattern}') failed: {e}")
        return []