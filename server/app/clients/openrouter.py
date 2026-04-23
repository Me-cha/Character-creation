"""OpenRouter LLM client for prompt enhancement."""
from __future__ import annotations

from typing import Any

import httpx

BASE_URL = "https://openrouter.ai/api/v1"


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
    ) -> str:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://ai-persona-studio.local",
            "X-Title": "AI Persona Studio",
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
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(f"{BASE_URL}/chat/completions", headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"]


openrouterClient = OpenRouterClient()
