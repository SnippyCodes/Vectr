import json
import os
import httpx
from typing import List, Dict, Optional

from dotenv import load_dotenv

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
    """
    Unified AI engine router supporting Groq, OpenRouter, Google Gemini, Ollama, and AWS Bedrock.
    Supports dynamic API keys and model overrides from frontend request headers,
    falling back to backend environment variables.
    """
    load_dotenv(override=True)
    active_provider = (provider or os.getenv("AI_PROVIDER", "groq")).lower().strip()

    formatted_messages = []
    if system_prompt:
        formatted_messages.append({"role": "system", "content": system_prompt})

    # Normalize messages structure (string vs Bedrock dict)
    for msg in messages:
        role = msg.get("role", "user")
        content = msg.get("content", "")
        if isinstance(content, list):
            # Extract text from list of dicts (e.g. Bedrock converse format)
            text_parts = [item.get("text", "") for item in content if isinstance(item, dict)]
            content = " ".join(text_parts) if text_parts else str(content)
        formatted_messages.append({"role": role, "content": str(content)})

    def _post_chat(url: str, key: Optional[str], model_name: str, extra_hdrs: Optional[dict] = None) -> Optional[str]:
        headers = {"Content-Type": "application/json"}
        if key:
            headers["Authorization"] = f"Bearer {key}"
        if extra_hdrs:
            headers.update(extra_hdrs)
        try:
            res = httpx.post(
                url,
                headers=headers,
                json={"model": model_name, "messages": formatted_messages, "temperature": temperature, "max_tokens": max_tokens},
                timeout=45.0,
            )
            if res.status_code == 200:
                return res.json()["choices"][0]["message"]["content"]
            print(f"Chat API error ({res.status_code}) from {url}: {res.text}")
        except Exception as e:
            print(f"Connection error to {url}: {e}")
        return None

    # --- 1. GROQ PROVIDER ---
    if active_provider == "groq" or (api_key and api_key.startswith("gsk_")) or os.getenv("GROQ_API_KEY"):
        groq_key = api_key if (api_key and (api_key.startswith("gsk_") or active_provider == "groq")) else os.getenv("GROQ_API_KEY", "").strip()
        if groq_key:
            out = _post_chat("https://api.groq.com/openai/v1/chat/completions", groq_key, model or os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip())
            if out: return out

    # --- 2. OPENROUTER PROVIDER ---
    if active_provider == "openrouter" or (api_key and api_key.startswith("sk-or-")) or os.getenv("OPENROUTER_API_KEY"):
        or_key = api_key if (api_key and (api_key.startswith("sk-or-") or active_provider == "openrouter")) else os.getenv("OPENROUTER_API_KEY", "").strip()
        if or_key:
            out = _post_chat(
                "https://openrouter.ai/api/v1/chat/completions",
                or_key,
                model or os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free").strip(),
                {"HTTP-Referer": "https://vectropensource.me", "X-Title": "Vectr AI Mentor"}
            )
            if out: return out

    # --- 3. GOOGLE GEMINI PROVIDER ---
    if active_provider == "gemini" or (api_key and api_key.startswith("AIza")) or os.getenv("GEMINI_API_KEY"):
        gemini_key = api_key if (api_key and (api_key.startswith("AIza") or active_provider == "gemini")) else os.getenv("GEMINI_API_KEY", "").strip()
        if gemini_key:
            out = _post_chat(
                "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
                gemini_key,
                model or os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip()
            )
            if out: return out

    # --- 4. OLLAMA PROVIDER (Local) ---
    if active_provider == "ollama":
        out = _post_chat(
            os.getenv("OLLAMA_URL", "http://127.0.0.1:11434/v1/chat/completions").strip(),
            None,
            model or os.getenv("OLLAMA_MODEL", "llama3.2").strip()
        )
        if out: return out

    # --- 5. AWS BEDROCK (Amazon Nova / Bedrock) ---
    bedrock_access_key = aws_access_key or os.getenv("AWS_ACCESS_KEY_ID")
    bedrock_secret_key = aws_secret_key or os.getenv("AWS_SECRET_ACCESS_KEY")
    bedrock_region = aws_region or os.getenv("AWS_REGION", "us-east-1").strip()
    if (active_provider in ["nova", "bedrock"] or bedrock_access_key) and bedrock_access_key and bedrock_secret_key:
        try:
            import boto3

            client = boto3.client(
                service_name="bedrock-runtime",
                region_name=bedrock_region,
                aws_access_key_id=bedrock_access_key,
                aws_secret_access_key=bedrock_secret_key,
            )
            model_id = model or os.getenv("NOVA_MODEL_ID", "amazon.nova-lite-v1:0")

            system_payload = [{"text": system_prompt}] if system_prompt else []
            bedrock_messages = []
            for msg in formatted_messages:
                if msg["role"] != "system":
                    bedrock_messages.append(
                        {"role": msg["role"], "content": [{"text": msg["content"]}]}
                    )

            response = client.converse(
                modelId=model_id,
                messages=bedrock_messages,
                system=system_payload,
                inferenceConfig={"temperature": temperature},
            )
            return response["output"]["message"]["content"][0]["text"]
        except Exception as e:
            print(f"AWS Bedrock fallback error: {e}")

    # --- 6. DEMO / OFFLINE FALLBACK ---
    return (
        "Hello! I am Vectr AI Assistant. "
        "To enable full live AI responses, add a free API key to `backend/.env` "
        "(e.g., `GROQ_API_KEY=gsk_...` or `OPENROUTER_API_KEY=sk-or-...`)."
    )


def ask_nova_about_issues(
    catalog: List[Dict], user_message: str, chat_history: List[Dict] = None
) -> str:
    """
    Sends the GitHub Catalog as a System Prompt to the AI engine and processes the chat.
    """
    if chat_history is None:
        chat_history = []

    system_prompt = f"""
You are an AI Project Manager assisting a developer contributing to open source repositories. 
Below is a catalog of all open issues across the organization's repositories:

{json.dumps(catalog, indent=2)}

YOUR TASK:
1. Greet the user and ask what kind of work they are looking for (e.g., frontend, backend, bug fixes, features).
2. Recommend 2-3 specific issues from the catalog based on their preferences. 
3. When recommending an issue, format it clearly: **[RepoName] Issue #123:** Title.
4. If the user explicitly selects an issue, output a special exact string anywhere in your response: 
   "SELECTED_ISSUE: RepoName/#123" so the system knows they chose it. Do not use this string otherwise.
"""

    messages = chat_history + [{"role": "user", "content": user_message}]
    return call_ai_engine(messages=messages, system_prompt=system_prompt, temperature=0.5)
