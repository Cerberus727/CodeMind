"""
Intent router: classifies user query into one of 6 tool intents using the LLM.
Returns a structured dict: {intent, target, extra}
"""
import json
import re
import logging
import httpx
from config import OLLAMA_BASE_URL, OLLAMA_LLM_MODEL

logger = logging.getLogger(__name__)

INTENT_SYSTEM = """You are an intent classifier for a codebase Q&A agent.
Given a user query, return ONLY a JSON object (no markdown, no explanation) with:
  "intent": one of ["explain_symbol", "find_implementation", "suggest_edit", "generate_from_pattern", "repository_overview", "general_qa"]
  "target": the specific function/class/feature name the user is asking about (empty string if none)
  "extra": any additional context (e.g. what pattern to follow for generate, what to improve for suggest)

Intent definitions:
- explain_symbol: user wants a detailed explanation of a specific function, class, or code block
- find_implementation: user wants to know where something is located or implemented
- suggest_edit: user wants improvements, refactoring, or bug fixes for existing code
- generate_from_pattern: user wants new code written that follows existing patterns in the codebase
- repository_overview: user asks about the project structure, file layout, directory tree, what files/folders/controllers/routes exist — NO code explanation needed
- general_qa: general questions about the codebase that don't fit the above

Examples:
Q: "explain the authenticate function" → {"intent":"explain_symbol","target":"authenticate","extra":""}
Q: "where is rate limiting handled?" → {"intent":"find_implementation","target":"rate limiting","extra":""}
Q: "improve the parse_csv function" → {"intent":"suggest_edit","target":"parse_csv","extra":"improve readability and error handling"}
Q: "write a new endpoint like get_user but for teams" → {"intent":"generate_from_pattern","target":"get_user","extra":"new endpoint for teams"}
Q: "what files exist?" → {"intent":"repository_overview","target":"","extra":""}
Q: "list all controllers" → {"intent":"repository_overview","target":"controller","extra":""}
Q: "show project structure" → {"intent":"repository_overview","target":"","extra":""}
Q: "what folders exist?" → {"intent":"repository_overview","target":"","extra":""}
Q: "what does this codebase do overall?" → {"intent":"general_qa","target":"","extra":""}
"""

# BUG-08 FIX: robust markdown fence stripper
_FENCE_RE = re.compile(r"^```[a-zA-Z]*\n?(.*?)\n?```$", re.DOTALL)


def _strip_markdown_fences(text: str) -> str:
    """Remove ``` fences from LLM output, case-insensitively."""
    text = text.strip()
    m = _FENCE_RE.match(text)
    if m:
        return m.group(1).strip()
    # Fallback: strip any leading/trailing ``` lines
    lines = text.splitlines()
    if lines and lines[0].strip().startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]
    return "\n".join(lines).strip()


def classify_intent(query: str) -> dict:
    """Returns {intent, target, extra}. Falls back to general_qa on any error."""
    try:
        resp = httpx.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json={
                "model": OLLAMA_LLM_MODEL,
                "stream": False,
                "messages": [
                    {"role": "system", "content": INTENT_SYSTEM},
                    {"role": "user",   "content": query},
                ],
                "options": {"temperature": 0},
            },
            timeout=30.0,
        )
        resp.raise_for_status()
        raw = resp.json()["message"]["content"].strip()
        text = _strip_markdown_fences(raw)
        result = json.loads(text)

        # Validate required fields exist
        if "intent" not in result:
            raise ValueError("Missing 'intent' field in classifier response")

        logger.info(
            f"[router] intent='{result.get('intent')}' "
            f"target='{result.get('target', '')}' "
            f"for query='{query[:60]}'"
        )
        return result

    except Exception as e:
        logger.warning(f"[router] Intent classification failed: {e}. Falling back to general_qa.")
        return {"intent": "general_qa", "target": "", "extra": ""}