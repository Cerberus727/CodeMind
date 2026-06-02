"""
Embeds text chunks using Ollama's nomic-embed-text model.
Uses the modern /api/embed batch endpoint for high throughput.
Falls back to legacy /api/embeddings per-item on older Ollama builds.
"""
import httpx
import time
import logging
from typing import List
from config import OLLAMA_BASE_URL, OLLAMA_EMBED_MODEL

logger = logging.getLogger(__name__)

BATCH_SIZE = 32  # chunks per batch (balance between throughput and memory)
MAX_RETRIES = 3

# Global client for connection reuse
_client = httpx.Client(timeout=120.0)


def close_embedder():
    _client.close()


def embed_texts(texts: List[str]) -> List[List[float]]:
    """Return embeddings for a list of texts using batched requests."""
    all_embeddings = []
    for i in range(0, len(texts), BATCH_SIZE):
        batch = texts[i : i + BATCH_SIZE]
        embeddings = _embed_batch(batch)
        all_embeddings.extend(embeddings)
    return all_embeddings


def embed_query(text: str) -> List[float]:
    """Embed a single query string."""
    return _embed_batch([text])[0]


def _embed_batch(texts: List[str]) -> List[List[float]]:
    """
    BUG-09 FIX: Use /api/embed (batch endpoint) instead of looping over
    /api/embeddings (legacy single-item endpoint).

    Falls back to the legacy endpoint if the batch endpoint is unavailable
    (older Ollama builds < 0.1.30).
    """
    t0 = time.time()

    for attempt in range(MAX_RETRIES):
        try:
            # Modern batch endpoint (Ollama >= 0.1.30)
            resp = _client.post(
                f"{OLLAMA_BASE_URL}/api/embed",
                json={"model": OLLAMA_EMBED_MODEL, "input": texts},
            )
            resp.raise_for_status()
            data = resp.json()

            # /api/embed returns {"embeddings": [[...], [...]]}
            embeddings = data.get("embeddings", [])
            if len(embeddings) == len(texts):
                elapsed = time.time() - t0
                logger.info(
                    f"[embedder] Batch embedded {len(texts)} texts in {elapsed:.2f}s "
                    f"via /api/embed"
                )
                return embeddings

            # Unexpected response shape — fall through to legacy
            logger.warning(
                f"[embedder] /api/embed returned {len(embeddings)} embeddings "
                f"for {len(texts)} texts; falling back to legacy endpoint."
            )
            break

        except httpx.HTTPStatusError as e:
            if e.response.status_code == 404:
                # Endpoint not found — this Ollama build doesn't support /api/embed
                logger.info("[embedder] /api/embed not found, using legacy /api/embeddings")
                break
            if attempt < MAX_RETRIES - 1:
                sleep_sec = 2 ** attempt
                logger.warning(f"[embedder] HTTP error: {e}. Retrying in {sleep_sec}s...")
                time.sleep(sleep_sec)
            else:
                logger.error(f"[embedder] Batch embed failed after {MAX_RETRIES} retries: {e}")
                raise RuntimeError("Failed to compute embeddings after retries.")

        except httpx.RequestError as e:
            if attempt < MAX_RETRIES - 1:
                sleep_sec = 2 ** attempt
                logger.warning(f"[embedder] Network error: {e}. Retrying in {sleep_sec}s...")
                time.sleep(sleep_sec)
            else:
                logger.error(f"[embedder] Network error after {MAX_RETRIES} retries: {e}")
                raise RuntimeError("Failed to reach Ollama after retries.")

    # Legacy fallback: /api/embeddings (one request per text)
    return _embed_batch_legacy(texts)


def _embed_batch_legacy(texts: List[str]) -> List[List[float]]:
    """Legacy single-item embedding loop for older Ollama builds."""
    results = []
    t0 = time.time()
    for text in texts:
        for attempt in range(MAX_RETRIES):
            try:
                resp = _client.post(
                    f"{OLLAMA_BASE_URL}/api/embeddings",
                    json={"model": OLLAMA_EMBED_MODEL, "prompt": text},
                )
                resp.raise_for_status()
                results.append(resp.json()["embedding"])
                break
            except httpx.HTTPError as e:
                if attempt == MAX_RETRIES - 1:
                    logger.error(f"[embedder] Legacy embed failed after {MAX_RETRIES} retries: {e}")
                    raise RuntimeError("Failed to compute embedding after retries.")
                sleep_sec = 2 ** attempt
                logger.warning(f"[embedder] Legacy embed error: {e}. Retrying in {sleep_sec}s...")
                time.sleep(sleep_sec)
    elapsed = time.time() - t0
    logger.info(f"[embedder] Legacy embedded {len(texts)} texts in {elapsed:.2f}s")
    return results