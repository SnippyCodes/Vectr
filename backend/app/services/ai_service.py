import os
from typing import Dict, List, Optional
import httpx
import re


class AIError(Exception):
    """Only stable error codes may cross the provider boundary."""


_PROVIDER_PREFIXES = {"groq": "gsk_", "openrouter": "sk-or-", "openai": "sk-", "gemini": "AIza"}
_MODELS_URLS = {
    "groq": "https://api.groq.com/openai/v1/models",
    "openrouter": "https://openrouter.ai/api/v1/models",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/models",
    "openai": "https://api.openai.com/v1/models",
}
_NON_CHAT_TOKENS = (
    "whisper", "tts", "audio", "realtime", "transcribe", "embedding",
    "moderation", "dall-e", "sora", "imagen", "veo", "aqa", "guard",
    "playai", "orpheus", "safeguard", "distil-whisper",
)


def _validate_provider_key(active_provider: str, api_key: Optional[str]) -> None:
    if api_key and (
        active_provider not in _PROVIDER_PREFIXES
        or not api_key.startswith(_PROVIDER_PREFIXES[active_provider])
        or (active_provider == "openai" and api_key.startswith("sk-or-"))
        or not api_key.isascii()
        or any(c.isspace() for c in api_key)
    ):
        raise AIError("invalid_key")


def _pretty_model_name(model_id: str) -> str:
    label = model_id.split("/")[-1].replace(":free", "")
    return label.replace("-", " ").title().replace("Gpt ", "GPT-").replace("Llm", "LLM")


def list_available_models(provider: Optional[str], api_key: Optional[str]) -> List[Dict]:
    """Fetch live chat-capable model IDs directly from the selected provider."""
    active_provider = (provider or os.getenv("AI_PROVIDER", "groq")).lower().strip()
    if active_provider not in _MODELS_URLS:
        raise AIError("invalid_request")
    key = (api_key or "").strip()
    _validate_provider_key(active_provider, key)
    if not key:
        env_var = f"{active_provider.upper()}_API_KEY"
        key = os.getenv(env_var, "").strip()
    if not key:
        raise AIError("missing_key")

    headers = {"Authorization": f"Bearer {key}"}
    if active_provider == "openrouter":
        headers.update({"HTTP-Referer": "https://vectropensource.me", "X-Title": "Vectr AI Mentor"})

    try:
        res = httpx.get(_MODELS_URLS[active_provider], headers=headers, timeout=httpx.Timeout(8.0, connect=4.0))
    except httpx.TimeoutException as exc:
        raise AIError("timeout") from exc
    except httpx.HTTPError as exc:
        raise AIError("provider_error") from exc

    if res.status_code != 200:
        raise AIError({
            401: "invalid_key",
            403: "access_denied",
            429: "rate_limited",
        }.get(res.status_code, "provider_error"))

    try:
        raw_items = res.json().get("data") or []
    except (ValueError, AttributeError) as exc:
        raise AIError("provider_error") from exc

    models: List[Dict] = []
    seen = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        raw_id = str(item.get("id") or "").strip()
        if not raw_id:
            continue
        mid = raw_id.removeprefix("models/") if active_provider == "gemini" else raw_id
        lower = mid.lower()
        if mid in seen or any(tok in lower for tok in _NON_CHAT_TOKENS):
            continue
        if active_provider == "openai" and not lower.startswith(("gpt-", "o1", "o3", "o4")):
            continue
        if active_provider == "groq" and item.get("active") is False:
            continue
        seen.add(mid)
        is_free = active_provider in {"groq", "gemini"} or lower.endswith(":free")
        if active_provider == "openrouter" and isinstance(item.get("pricing"), dict):
            pr = item["pricing"]
            if str(pr.get("prompt", "1")) in ("0", "0.0") and str(pr.get("completion", "1")) in ("0", "0.0"):
                is_free = True
        name = str(item.get("name") or "").strip() or _pretty_model_name(mid)
        if active_provider == "openrouter":
            name = name.replace(" (free)", "").strip()
        models.append({"id": mid, "name": name[:64], "isFree": is_free, "tag": "Live"})

    preferred = (
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "qwen/qwen3-32b",
        "gemini-2.5-flash",
        "gemini-2.0-flash",
        "gpt-4o-mini",
        "gpt-4o",
    )

    def _sort_key(entry: Dict):
        eid = entry["id"]
        pref_idx = preferred.index(eid) if eid in preferred else len(preferred)
        return (0 if entry["isFree"] else 1, pref_idx, eid.lower())

    models.sort(key=_sort_key)
    return models[:40]


def call_ai_engine(
    messages: List[Dict],
    system_prompt: Optional[str] = None,
    temperature: float = 0.5,
    max_tokens: int = 1500,
    provider: Optional[str] = None,
    api_key: Optional[str] = None,
    model: Optional[str] = None,
) -> str:
    """Keep user-supplied credentials and requests with their chosen provider."""
    if model and (re.match(r"^(gsk_|sk-|AIza|ghp_|github_pat_)", model, re.I)
                  or not re.fullmatch(r"[a-zA-Z0-9_.:/@+-]{1,180}", model)):
        raise AIError("invalid_model")
    failure = "missing_key"
    active_provider = (provider or os.getenv("AI_PROVIDER", "groq")).lower().strip()

    if active_provider not in {"groq", "openrouter", "gemini", "openai", "ollama"}:
        raise AIError("invalid_request")
    _validate_provider_key(active_provider, api_key)

    formatted_messages = []
    if system_prompt:
        formatted_messages.append({"role": "system", "content": system_prompt})

    for msg in messages:
        role = msg.get("role", "user")
        content = msg.get("content", "")
        if isinstance(content, list):
            text_parts = [item.get("text", "") for item in content if isinstance(item, dict)]
            content = " ".join(text_parts) if text_parts else str(content)
        formatted_messages.append({"role": role, "content": str(content)})

    GROQ_MODELS = [
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "qwen/qwen3-32b",
        "meta-llama/llama-4-scout-17b-16e-instruct",
    ]
    OPENROUTER_MODELS = [
        "meta-llama/llama-3.3-70b-instruct:free",
        "qwen/qwen-2.5-72b-instruct:free",
        "google/gemma-3-27b-it:free",
        "mistralai/mistral-small-3.1-24b-instruct:free",
    ]

    def _post_chat(url: str, key: Optional[str], model_candidates: List[str], extra_hdrs: Optional[dict] = None) -> Optional[str]:
        nonlocal failure
        headers = {"Content-Type": "application/json"}
        if key:
            headers["Authorization"] = f"Bearer {key}"
        if extra_hdrs:
            headers.update(extra_hdrs)
        seen = []
        for m in model_candidates:
            if not m or m in seen:
                continue
            seen.append(m)
            try:
                res = httpx.post(
                    url,
                    headers=headers,
                    json={"model": m, "messages": formatted_messages, "temperature": temperature, "max_tokens": max_tokens},
                    timeout=httpx.Timeout(20, connect=5),
                )
                if res.status_code == 200:
                    content = res.json()["choices"][0]["message"]["content"]
                    if isinstance(content, str) and content.strip():
                        return content
                failure = {
                    400: "invalid_request", 401: "invalid_key", 402: "no_credit",
                    403: "access_denied", 404: "invalid_model", 413: "too_large",
                    429: "rate_limited",
                }.get(res.status_code, "provider_error")
                if res.status_code != 429:
                    break
            except httpx.TimeoutException:
                failure = "timeout"
                break
            except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
                failure = "provider_error"
                break
        return None

    def _try_provider(target: str, explicit_key: Optional[str], explicit_model: Optional[str]) -> Optional[str]:
        nonlocal failure
        if target == "groq":
            key = (explicit_key or os.getenv("GROQ_API_KEY", "")).strip()
            if key:
                first = explicit_model or os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()
                return _post_chat("https://api.groq.com/openai/v1/chat/completions", key, [first, *GROQ_MODELS])
        elif target == "openrouter":
            key = (explicit_key or os.getenv("OPENROUTER_API_KEY", "")).strip()
            if key:
                first = explicit_model or os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free").strip()
                return _post_chat(
                    "https://openrouter.ai/api/v1/chat/completions",
                    key,
                    [first, *OPENROUTER_MODELS],
                    {"HTTP-Referer": "https://vectropensource.me", "X-Title": "Vectr AI Mentor"},
                )
        elif target == "gemini":
            key = (explicit_key or os.getenv("GEMINI_API_KEY", "")).strip()
            if key:
                return _post_chat(
                    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
                    key,
                    [explicit_model or os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip()],
                )
        elif target == "openai":
            key = (explicit_key or os.getenv("OPENAI_API_KEY", "")).strip()
            if key:
                return _post_chat("https://api.openai.com/v1/chat/completions", key, [explicit_model or "gpt-4o"])
        elif target == "ollama":
            return _post_chat(
                os.getenv("OLLAMA_URL", "http://127.0.0.1:11434/v1/chat/completions").strip(),
                None,
                [explicit_model or os.getenv("OLLAMA_MODEL", "llama3.2").strip()],
            )
        return None

    # 1. Try the explicitly active provider first with caller-provided credentials
    out = _try_provider(active_provider, api_key, model)
    if out:
        return out

    if provider or api_key:
        raise AIError(failure)

    # 2. Fall back through server-configured providers in order (using server env defaults, not mismatched key/model)
    for fallback in ("groq", "openrouter", "gemini"):
        if fallback == active_provider:
            continue
        out = _try_provider(fallback, None, None)
        if out:
            return out

    raise AIError(failure)
