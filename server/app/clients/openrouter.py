"""OpenRouter LLM client for prompt enhancement and agent tool-calling."""

from __future__ import annotations

from typing import Any

import httpx

BASE_URL = "https://openrouter.ai/api/v1"

_COMMON_HEADERS = {
    "HTTP-Referer": "https://ai-persona-studio.local",
    "X-Title": "AI Persona Studio",
}


class OpenRouterClient:
    async def generate_text(
        self,
        *,
        api_key: str,
        model: str,
        system: str,
        user: str,
        temperature: float = 0.4,
        max_tokens: int = 1200,
        session_id: str | None = None,
    ) -> str:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            **_COMMON_HEADERS,
        }
        payload: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if session_id:
            payload["session_id"] = session_id
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(
                f"{BASE_URL}/chat/completions", headers=headers, json=payload
            )
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"]

    async def chat_with_tools(
        self,
        *,
        api_key: str,
        model: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | dict[str, Any] = "auto",
        temperature: float = 0.3,
        max_tokens: int = 2048,
        extra_body: dict[str, Any] | None = None,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        """Single turn of an OpenAI-compatible chat-completions call with tool support.

        Returns the first choice's message verbatim so the caller can inspect
        ``tool_calls`` and ``content``. The caller is responsible for the
        outer ReAct loop: append the assistant message, append tool results
        (role=``tool``, matching ``tool_call_id``), call again.
        """
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            **_COMMON_HEADERS,
        }
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = tool_choice
        if session_id:
            payload["session_id"] = session_id
        if extra_body:
            payload.update(extra_body)

        async with httpx.AsyncClient(timeout=180) as client:
            resp = await client.post(
                f"{BASE_URL}/chat/completions", headers=headers, json=payload
            )
            resp.raise_for_status()
            data = resp.json()

        choices = data.get("choices") or []
        if not choices:
            raise RuntimeError("OpenRouter returned no choices.")
        message = choices[0].get("message") or {}
        return {
            "message": message,
            "finish_reason": choices[0].get("finish_reason"),
            "usage": data.get("usage"),
            "model": data.get("model"),
            "id": data.get("id"),
        }


openrouterClient = OpenRouterClient()
