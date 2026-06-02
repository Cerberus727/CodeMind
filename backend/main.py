"""
FastAPI backend for the Local Codebase Q&A Agent.

Routes:
  POST /ingest          — ingest a repo (local path or GitHub URL)
  GET  /repos           — list ingested repos
  GET  /repos/{repo_id} — stats for a repo
  DELETE /repos/{repo_id} — delete a repo from the vector store
  POST /chat            — SSE streaming chat endpoint
  GET  /health          — health check + Ollama connectivity
"""
import asyncio
import json
import hashlib
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import httpx

from config import OLLAMA_BASE_URL, OLLAMA_LLM_MODEL, OLLAMA_EMBED_MODEL
from ingestion.loader import resolve_source, iter_source_files
from ingestion.parser import chunk_file
from ingestion.embedder import embed_texts, close_embedder
from vectorstore.chroma import upsert_chunks, delete_repo, list_repos, collection_stats, update_repo_metadata
from agent.router import classify_intent
from agent.tools import dispatch

import logging
import time
import collections
from contextlib import asynccontextmanager

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger(__name__)

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting up Codebase Agent API...")
    yield
    logger.info("Shutting down... Cleaning up connections.")
    close_embedder()

app = FastAPI(title="Codebase Agent API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],   # tighten this in production
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── In-memory ingestion progress tracker ─────────────────────────────────────
_ingestion_status: dict[str, dict] = {}
_ingestion_locks: dict[str, asyncio.Lock] = collections.defaultdict(asyncio.Lock)


# ── Pydantic models ───────────────────────────────────────────────────────────

class IngestRequest(BaseModel):
    source: str          # local path OR GitHub URL
    repo_id: Optional[str] = None   # custom ID; auto-derived if omitted

class ChatRequest(BaseModel):
    query: str
    repo_id: str


# ── Helper ────────────────────────────────────────────────────────────────────

def _derive_repo_id(source: str) -> str:
    slug = source.rstrip("/").split("/")[-1].removesuffix(".git")
    h = hashlib.md5(source.encode()).hexdigest()[:6]
    return f"{slug}-{h}"


def _build_embed_text(chunk: dict) -> str:
    parts = []
    if chunk.get("file"):
        parts.append(f"File: {chunk['file']}")
    if chunk.get("language"):
        parts.append(f"Language: {chunk['language']}")
    if chunk.get("symbol_name"):
        parts.append(f"Symbol: {chunk['symbol_name']}")
    header = "\n".join(parts)
    content = chunk.get("content", "")
    return f"{header}\n\n{content}" if header else content


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    """Check FastAPI is up and Ollama is reachable."""
    ollama_ok = False
    models = []
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(f"{OLLAMA_BASE_URL}/api/tags")
            r.raise_for_status()
            models = [m["name"] for m in r.json().get("models", [])]
            ollama_ok = True
    except Exception as e:
        pass
    return {
        "status": "ok",
        "ollama": ollama_ok,
        "ollama_url": OLLAMA_BASE_URL,
        "available_models": models,
        "required_models": [OLLAMA_LLM_MODEL, OLLAMA_EMBED_MODEL],
    }


@app.post("/ingest")
async def ingest(req: IngestRequest, background_tasks: BackgroundTasks):
    repo_id = req.repo_id or _derive_repo_id(req.source)
    
    # Check if already ingesting
    if _ingestion_locks[repo_id].locked():
        raise HTTPException(status_code=409, detail=f"Ingestion for repo_id={repo_id} is already in progress.")
        
    _ingestion_status[repo_id] = {
        "status":       "queued",
        "processed":    0,      # chunks embedded so far
        "total":        0,      # total chunks (updated to files count initially, then chunks at end)
        "files_total":  0,      # source files discovered
        "files_failed": 0,      # files that raised a parse/embed error
        "elapsed_sec":  None,   # wall-clock seconds when done
        "error":        None,
    }
    background_tasks.add_task(_run_ingestion_with_lock, req.source, repo_id)
    return {"repo_id": repo_id, "status": "ingestion started"}

async def _run_ingestion_with_lock(source: str, repo_id: str):
    async with _ingestion_locks[repo_id]:
        t0 = time.time()
        try:
            await _run_ingestion(source, repo_id)
            elapsed = round(time.time() - t0, 2)
            _ingestion_status[repo_id]["elapsed_sec"] = elapsed
            logger.info(f"[main] Ingestion completed for repo={repo_id} in {elapsed}s")
        except Exception as e:
            _ingestion_status[repo_id]["elapsed_sec"] = round(time.time() - t0, 2)
            logger.error(f"[main] Ingestion failed for repo={repo_id}: {e}")
            # Ensure failure state is recorded
            _ingestion_status[repo_id]["status"] = "error"
            _ingestion_status[repo_id]["error"] = str(e)

async def _run_ingestion(source: str, repo_id: str):
    try:
        _ingestion_status[repo_id]["status"] = "resolving"

        # Run blocking IO in thread pool
        loop = asyncio.get_running_loop()
        repo_root = await loop.run_in_executor(None, resolve_source, source)

        files = list(iter_source_files(repo_root))
        _ingestion_status[repo_id]["files_total"] = len(files)
        _ingestion_status[repo_id]["total"] = len(files)   # file count shown until chunking starts
        _ingestion_status[repo_id]["status"] = "chunking"

        # Delete old data for this repo first
        await loop.run_in_executor(None, delete_repo, repo_id)

        _ingestion_status[repo_id]["status"] = "embedding"
        
        EMBED_BATCH = 64
        buffer = []
        processed_count = 0
        files_failed = 0

        for f in files:
            try:
                chunks = await loop.run_in_executor(None, chunk_file, f)
            except Exception as parse_err:
                logger.warning(f"[main] Skipping file {f}: {parse_err}")
                files_failed += 1
                _ingestion_status[repo_id]["files_failed"] = files_failed
                continue
            buffer.extend(chunks)
            
            while len(buffer) >= EMBED_BATCH:
                batch = buffer[:EMBED_BATCH]
                buffer = buffer[EMBED_BATCH:]
                
                texts = [_build_embed_text(c) for c in batch]
                embeddings = await loop.run_in_executor(None, embed_texts, texts)
                await loop.run_in_executor(None, upsert_chunks, batch, embeddings, repo_id)
                processed_count += len(batch)
                _ingestion_status[repo_id]["processed"] = processed_count

        # Flush remaining
        if buffer:
            texts = [_build_embed_text(c) for c in buffer]
            embeddings = await loop.run_in_executor(None, embed_texts, texts)
            await loop.run_in_executor(None, upsert_chunks, buffer, embeddings, repo_id)
            processed_count += len(buffer)
            _ingestion_status[repo_id]["processed"] = processed_count

        _ingestion_status[repo_id]["status"]      = "done"
        _ingestion_status[repo_id]["total"]       = processed_count   # final: chunk count
        _ingestion_status[repo_id]["files_failed"] = files_failed

        # Persist the filesystem path so the repository_overview tool can
        # answer structural questions without re-running the resolver.
        await loop.run_in_executor(
            None,
            lambda: update_repo_metadata(repo_id, repo_root=str(repo_root), source=source),
        )

    except Exception as e:
        _ingestion_status[repo_id]["status"] = "error"
        _ingestion_status[repo_id]["error"] = str(e)
        raise


@app.get("/ingest/{repo_id}/status")
async def ingest_status(repo_id: str):
    if repo_id not in _ingestion_status:
        raise HTTPException(404, f"No ingestion record for repo_id={repo_id}")
    return _ingestion_status[repo_id]


@app.get("/repos")
async def get_repos():
    loop = asyncio.get_running_loop()
    repos = await loop.run_in_executor(None, list_repos)
    return {"repos": repos}


@app.get("/repos/{repo_id}")
async def get_repo_stats(repo_id: str):
    loop = asyncio.get_running_loop()
    stats = await loop.run_in_executor(None, collection_stats, repo_id)
    return stats


@app.delete("/repos/{repo_id}")
async def remove_repo(repo_id: str):
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(None, delete_repo, repo_id)
    return {"deleted": repo_id}


@app.get("/repos/{repo_id}/files")
async def get_repo_files(repo_id: str):
    """List all source files in the repository recursively."""
    from vectorstore.chroma import get_repo_root
    loop = asyncio.get_running_loop()
    repo_root_str = await loop.run_in_executor(None, get_repo_root, repo_id)
    if not repo_root_str:
        raise HTTPException(status_code=404, detail=f"No root path stored for repo_id={repo_id}")
        
    root_path = Path(repo_root_str)
    if not root_path.exists():
        raise HTTPException(status_code=404, detail=f"Repository root path does not exist: {repo_root_str}")
        
    try:
        files_list = await loop.run_in_executor(
            None,
            lambda: [str(p.relative_to(root_path)).replace("\\", "/") for p in iter_source_files(root_path)]
        )
        return {"files": files_list}
    except Exception as e:
        logger.error(f"Failed to list files for repo {repo_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/repos/{repo_id}/file")
async def get_repo_file(repo_id: str, path: str):
    """Get content of a file in the repository."""
    from vectorstore.chroma import get_repo_root
    loop = asyncio.get_running_loop()
    repo_root_str = await loop.run_in_executor(None, get_repo_root, repo_id)
    if not repo_root_str:
        raise HTTPException(status_code=404, detail=f"No root path stored for repo_id={repo_id}")
        
    root_path = Path(repo_root_str)
    resolved_file_path = (root_path / path).resolve()
    
    # Security: check directory traversal
    if not str(resolved_file_path).startswith(str(root_path.resolve())):
        raise HTTPException(status_code=403, detail="Access denied")
        
    if not resolved_file_path.exists() or not resolved_file_path.is_file():
        raise HTTPException(status_code=404, detail="File not found")
        
    try:
        content = await loop.run_in_executor(
            None,
            lambda: resolved_file_path.read_text(encoding="utf-8", errors="replace")
        )
        return {"content": content}
    except Exception as e:
        logger.error(f"Failed to read file {path} in repo {repo_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/chat")
async def chat(req: ChatRequest):
    """
    SSE streaming endpoint.
    Each event is a JSON line: data: {"type": ..., "data": ...}\n\n
    Types: intent | citations | token | done | error
    """
    async def event_stream():
        try:
            t0 = time.time()
            logger.info(f"[chat] Received query for repo={req.repo_id}")
            # Classify intent (blocking, but fast)
            loop = asyncio.get_running_loop()
            intent_result = await loop.run_in_executor(
                None, classify_intent, req.query
            )

            async for event in dispatch(req.query, intent_result, req.repo_id):
                yield f"data: {json.dumps(event)}\n\n"
                
            logger.info(f"[chat] Completed response in {time.time() - t0:.2f}s")
        except asyncio.CancelledError:
            logger.info("[chat] Client disconnected during streaming")
        except Exception as e:
            logger.error(f"[chat] Streaming error: {e}", exc_info=True)
            yield f"data: {json.dumps({'type': 'error', 'data': str(e)})}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


# ── Dev entry point ───────────────────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)