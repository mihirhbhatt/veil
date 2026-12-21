"""Model adapters for Veil's local privacy-first prototype.

Only sanitized messages should be passed to these adapters.
"""
from __future__ import annotations

import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

SYSTEM_PROMPT = (
    "You are a helpful assistant. The user's message may contain privacy placeholders "
    "such as [PERSON_1], [EMAIL_1], or [ADDRESS_1]. Treat these as opaque literal tokens. "
    "Preserve them exactly when needed; never guess or invent the hidden values."
)


class ProviderError(RuntimeError):
    """Safe-to-display provider error; does not include request content."""


def provider_settings() -> dict[str, object]:
    provider = os.getenv("PROVIDER", "ollama").strip().lower()
    if provider not in {"ollama", "openai_compatible"}:
        provider = "ollama"
    if provider == "ollama":
        return {
            "provider": provider,
            "label": "Ollama · local",
            "model": os.getenv("OLLAMA_MODEL", "llama3.2:3b"),
            "model_enabled": True,
        }
    return {
        "provider": provider,
        "label": "OpenAI-compatible API",
        "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
        "model_enabled": bool(os.getenv("OPENAI_API_KEY", "").strip()),
    }


def _request_json(url: str, payload: dict, headers: dict[str, str] | None = None) -> dict:
    body = json.dumps(payload).encode("utf-8")
    request_headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if headers:
        request_headers.update(headers)
    request = Request(url, data=body, headers=request_headers, method="POST")
    try:
        with urlopen(request, timeout=120) as response:
            raw = response.read(2_000_000)
    except HTTPError as exc:
        raise ProviderError(f"Model provider returned HTTP {exc.code}. Check the model and provider settings.") from None
    except URLError:
        raise ProviderError("Could not reach the model provider. Check that it is running and reachable from this device.") from None
    except TimeoutError:
        raise ProviderError("The model request timed out. Try again or choose a smaller/faster model.") from None
    try:
        decoded = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ProviderError("The model provider returned an unreadable response.") from None
    if not isinstance(decoded, dict):
        raise ProviderError("The model provider returned an unexpected response.")
    return decoded


class OllamaProvider:
    def __init__(self) -> None:
        self.base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
        self.model = os.getenv("OLLAMA_MODEL", "llama3.2:3b")

    def chat(self, messages: list[dict[str, str]]) -> str:
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *messages],
            "stream": False,
        }
        result = _request_json(self.base_url + "/api/chat", payload)
        message = result.get("message") or {}
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str):
            raise ProviderError("Ollama returned no text. Check that the selected model is available.")
        return content


class OpenAICompatibleProvider:
    """Optional API adapter; the key stays in the local server environment."""

    def __init__(self) -> None:
        self.base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        self.model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
        self.api_key = os.getenv("OPENAI_API_KEY", "").strip()

    def chat(self, messages: list[dict[str, str]]) -> str:
        if not self.api_key:
            raise ProviderError("Set OPENAI_API_KEY in the local environment before using API mode.")
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *messages],
            "stream": False,
        }
        result = _request_json(
            self.base_url + "/chat/completions",
            payload,
            {"Authorization": "Bearer " + self.api_key},
        )
        choices = result.get("choices") or []
        if not choices or not isinstance(choices[0], dict):
            raise ProviderError("The API provider returned no answer.")
        message = choices[0].get("message") or {}
        content = message.get("content") if isinstance(message, dict) else None
        if isinstance(content, list):
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        if not isinstance(content, str):
            raise ProviderError("The API provider returned no text.")
        return content


def build_provider():
    settings = provider_settings()
    if settings["provider"] == "openai_compatible":
        return OpenAICompatibleProvider()
    return OllamaProvider()
