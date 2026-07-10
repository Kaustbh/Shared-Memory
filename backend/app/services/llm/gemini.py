from __future__ import annotations

import json
import random
from dataclasses import dataclass
from typing import Any

import google.generativeai as genai

from app.core.config import Settings


@dataclass
class GeminiResponse:
    raw_text: str
    json_data: dict[str, Any] | list[Any] | None


class GeminiClient:
    def __init__(self, settings: Settings):
        self.settings = settings

         # Collect all valid, non-empty keys into a list
        self.api_keys = [
            key for key in [
                self.settings.gemini_api_key1,
                self.settings.gemini_api_key2,
                self.settings.gemini_api_key3
            ] if key.strip()
        ]

        selected_key = random.choice(self.api_keys)
        if selected_key:
            genai.configure(api_key=selected_key)

    def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> GeminiResponse:
        if not self.settings.gemini_api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured")

        model = genai.GenerativeModel(
            model_name=self.settings.gemini_model_name,
            system_instruction=system_prompt,
        )
        
        response = model.generate_content(
            user_prompt,
            generation_config=genai.GenerationConfig(
                temperature=temperature,
                response_mime_type="application/json",
            )
        )
        
        raw_text = response.text
        
        json_data = None
        if raw_text:
            clean_text = raw_text.strip()
            if clean_text.startswith("```json"):
                clean_text = clean_text[7:]
            elif clean_text.startswith("```"):
                clean_text = clean_text[3:]
            if clean_text.endswith("```"):
                clean_text = clean_text[:-3]
            clean_text = clean_text.strip()
            
            try:
                json_data = json.loads(clean_text)
            except json.JSONDecodeError:
                json_data = None
        return GeminiResponse(raw_text=raw_text, json_data=json_data)

