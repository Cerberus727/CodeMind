import os
import hashlib
import shutil
import fnmatch
import logging
from pathlib import Path
from typing import Generator
import git

from config import CLONE_DIR, LANGUAGE_MAP, IGNORE_PATTERNS

logger = logging.getLogger(__name__)

MAX_FILE_SIZE = 1 * 1024 * 1024  # 1 MB


def _should_ignore_name(name: str) -> bool:
    for pattern in IGNORE_PATTERNS:
        if fnmatch.fnmatch(name, pattern):
            return True
    return False


def _should_ignore(path: Path) -> bool:
    for pattern in IGNORE_PATTERNS:
        if fnmatch.fnmatch(path.name, pattern):
            return True
        if any(fnmatch.fnmatch(part, pattern) for part in path.parts):
            return True
    return False


def _clone_dir_name(source: str) -> str:
    """
    BUG-07 FIX: Build a collision-safe clone directory name.
    Two repos from different orgs with the same base name no longer collide.

    Format: <repo_slug>-<md5[:6]>
    Example: api-a3f1c9
    """
    repo_slug = source.rstrip("/").split("/")[-1].removesuffix(".git")
    url_hash = hashlib.md5(source.encode()).hexdigest()[:6]
    return f"{repo_slug}-{url_hash}"


def resolve_source(source: str) -> Path:
    """
    Given a local path string or a GitHub URL, return a local Path to the repo root.
    Clones GitHub repos into CLONE_DIR using a collision-safe directory name.
    """
    if source.startswith("http://") or source.startswith("https://") or source.startswith("git@"):
        dir_name = _clone_dir_name(source)
        dest = CLONE_DIR / dir_name
        if dest.exists():
            logger.info(f"[loader] Repo exists at {dest}. Removing for fresh clone.")
            try:
                shutil.rmtree(dest, ignore_errors=True)
            except Exception as e:
                logger.warning(f"[loader] Failed to fully clean {dest}: {e}")
        logger.info(f"[loader] Cloning {source} → {dest}")
        git.Repo.clone_from(
            source,
            dest,
            depth=1,
            env={
                "GIT_HTTP_MAX_REQUEST_BUFFER": "100M",
                "GIT_TERMINAL_PROMPT": "0",   # prevent hanging on auth prompts
            },
        )
        return dest

    local = Path(source).expanduser().resolve()
    if not local.exists():
        raise FileNotFoundError(f"Path not found: {local}")
    return local


def iter_source_files(repo_root: Path) -> Generator[Path, None, None]:
    """Yield all supported source files under repo_root, respecting ignore patterns."""
    for root, dirs, files in os.walk(repo_root):
        # Early pruning of directories modifies the list inplace
        dirs[:] = [d for d in dirs if not _should_ignore_name(d)]

        for f in files:
            if _should_ignore_name(f):
                continue
            path = Path(root) / f
            if path.suffix in LANGUAGE_MAP and not path.is_symlink():
                try:
                    if path.stat().st_size <= MAX_FILE_SIZE:
                        yield path
                    else:
                        logger.warning(f"[loader] Skipping huge file: {path}")
                except OSError:
                    continue