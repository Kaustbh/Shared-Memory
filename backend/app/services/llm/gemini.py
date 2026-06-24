from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings


@dataclass
class GeminiResponse:
    raw_text: str
    json_data: dict[str, Any] | list[Any] | None


class GeminiClient:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _endpoint(self) -> str:
        return (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.settings.gemini_model_name}:generateContent?key={self.settings.gemini_api_key}"
        )

    def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> GeminiResponse:
        if not self.settings.gemini_api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured")

        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": f"{system_prompt}\n\n{user_prompt}"}],
                }
            ],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
            },
        }
        with httpx.Client(timeout=self.settings.gemini_timeout_seconds) as client:
            response = client.post(self._endpoint(), json=payload)
            response.raise_for_status()
            body = response.json()
        candidates = body.get("candidates", [])
        raw_text = ""
        if candidates:
            parts = candidates[0].get("content", {}).get("parts", [])
            if parts:
                raw_text = parts[0].get("text", "")
        json_data = None
        if raw_text:
            try:
                json_data = json.loads(raw_text)
            except json.JSONDecodeError:
                json_data = None
        return GeminiResponse(raw_text=raw_text, json_data=json_data)

