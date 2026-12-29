import os
from typing import Dict, List, Optional
import httpx
import re


class AIError(Exception):
    """Only stable error codes may cross the provider boundary."""


def call_ai_engine(
    messages: List[Dict],
    system_prompt: Optional[str] = None,
    temperature: float = 0.5,
    max_tokens: int = 1500,
    provider: Optional[str] = None,
    api_key: Optional[str] = None,
    model: Optional[str] = None,
    aws_access_key: Optional[str] = None,
    aws_secret_key: Optional[str] = None,
    aws_region: Optional[str] = None,
) -> str:
    """Keep user-supplied credentials and requests with their chosen provider."""
    if model and (re.match(r"^(gsk_|sk-|AIza|AKIA|ASIA|ghp_|github_pat_)", model, re.I)
                  or not re.fullmatch(r"[a-zA-Z0-9_.:/@+-]{1,180}", model)):
        raise AIError("invalid_model")
    failure = "missing_key"
    active_provider = (provider or os.getenv("AI_PROVIDER", "groq")).lower().strip()

    if active_provider not in {"groq", "openrouter", "gemini", "openai", "ollama", "nova", "bedrock"}:
        raise AIError("invalid_request")
    prefixes = {"groq": "gsk_", "openrouter": "sk-or-", "openai": "sk-", "gemini": "AIza"}
    if api_key and (active_provider not in prefixes or not api_key.startswith(prefixes[active_provider])
                    or (active_provider == "openai" and api_key.startswith("sk-or-"))
                    or not api_key.isascii() or any(c.isspace() for c in api_key)):
        raise AIError("invalid_key")
    if bool(aws_access_key) != bool(aws_secret_key) or (aws_access_key and active_provider not in {"nova", "bedrock"}):
        raise AIError("invalid_key")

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
        elif target in ("nova", "bedrock"):
            access = aws_access_key or os.getenv("AWS_ACCESS_KEY_ID")
            secret = aws_secret_key or os.getenv("AWS_SECRET_ACCESS_KEY")
            region = aws_region or os.getenv("AWS_REGION", "us-east-1").strip()
            if access and secret:
                try:
                    import boto3

                    client = boto3.client(
                        service_name="bedrock-runtime",
                        region_name=region,
                        aws_access_key_id=access,
                        aws_secret_access_key=secret,
                    )
                    system_payload = [{"text": system_prompt}] if system_prompt else []
                    bedrock_messages = [
                        {"role": m["role"], "content": [{"text": m["content"]}]}
                        for m in formatted_messages
                        if m["role"] != "system"
                    ]
                    response = client.converse(
                        modelId=explicit_model or os.getenv("NOVA_MODEL_ID", "amazon.nova-lite-v1:0"),
                        messages=bedrock_messages,
                        system=system_payload,
                        inferenceConfig={"temperature": temperature},
                    )
                    return response["output"]["message"]["content"][0]["text"]
                except Exception:
                    failure = "provider_error"
        return None

    # 1. Try the explicitly active provider first with caller-provided credentials
    out = _try_provider(active_provider, api_key, model)
    if out:
        return out

    if provider or api_key or aws_access_key or aws_secret_key:
        raise AIError(failure)

    # 2. Fall back through server-configured providers in order (using server env defaults, not mismatched key/model)
    for fallback in ("groq", "openrouter", "gemini", "bedrock"):
        if fallback == active_provider:
            continue
        out = _try_provider(fallback, None, None)
        if out:
            return out

    raise AIError(failure)
