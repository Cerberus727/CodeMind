import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env BEFORE any os.getenv() calls so environment overrides work.
load_dotenv()

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_LLM_MODEL = os.getenv("OLLAMA_LLM_MODEL", "qwen2.5-coder:7b")
OLLAMA_EMBED_MODEL = os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")


CHROMA_PERSIST_DIR = os.getenv("CHROMA_PERSIST_DIR", "./chroma_db")
CHROMA_COLLECTION_NAME = "codebase"

CLONE_DIR = Path(os.getenv("CLONE_DIR", "./cloned_repos"))
CLONE_DIR.mkdir(parents=True, exist_ok=True)

MAX_CHUNK_CHARS = 3000
CHUNK_OVERLAP_LINES = 3     

TOP_K = 8

LANGUAGE_MAP = {
    ".py":   "python",
    ".js":   "javascript",
    ".jsx":  "javascript",
    ".ts":   "typescript",
    ".tsx":  "typescript",
    ".java": "java",
    ".cpp":  "cpp",
    ".cc":   "cpp",
    ".cxx":  "cpp",
    ".c":    "cpp",
    ".go":   "go",
    ".rs":   "rust",
}

# Files/dirs to always skip
IGNORE_PATTERNS = [
    "__pycache__", ".git", "node_modules", ".venv", "venv",
    "dist", "build", ".next", "*.min.js", "*.lock", "*.sum",
    "*.png", "*.jpg", "*.jpeg", "*.gif", "*.ico", "*.svg",
    "*.pdf", "*.zip", "*.tar", "*.gz",
]