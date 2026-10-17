from __future__ import annotations

import json
import logging
import random
from dataclasses import dataclass
from typing import Any, Type, TypeVar
from pydantic import BaseModel

# Correctly import ONLY the new modern Google GenAI SDK
from google import genai
from google.genai import types
from google.genai.errors import APIError

from app.core.config import Settings

logger = logging.getLogger(__name__)

# Use Generic Type bound for Pydantic Schema mapping
T = TypeVar("T", bound=BaseModel)

@dataclass
class GeminiResponse:
    raw_text: str
    json_data: dict[str, Any] | list[Any] | None


class GeminiClient:
    def __init__(self, settings: Settings):
        self.settings = settings
        
        # Clean and store all valid, non-empty keys
        self._api_keys = [
            key.strip() for key in [
                self.settings.gemini_api_key1,
                self.settings.gemini_api_key2,
                self.settings.gemini_api_key3
            ] if key and key.strip()
        ]
        
        if not self._api_keys:
            raise RuntimeError("Gemini pipeline initialization failed: No valid API keys provided.")

    def _get_random_client(self) -> genai.Client:
        """Dynamically picks a fresh key for every request to guarantee load balancing."""
        selected_key = random.choice(self._api_keys)
        return genai.Client(api_key=selected_key)

    def generate(
        self, 
        system_prompt: str, 
        user_prompt: str, 
        temperature: float = 0.2,
    ) -> GeminiResponse:
        """
        Executes structural content generation with dynamic key rotation and fallback handling.
        """
        client = self._get_random_client()
        
        # Define configuration safely using server-side constraints
        config_args: dict[str, Any] = {
            "system_instruction": system_prompt,
            "temperature": temperature,
            "response_mime_type": "application/json",
        }

        try:
            response = client.models.generate_content(
                model=self.settings.gemini_model_name,
                contents=[user_prompt],
                config=types.GenerateContentConfig(**config_args),
            )
            
            raw_text = response.text or ""
            clean_text = raw_text.strip()
            logger.info("Gemini response received: %s", clean_text)  # Log first 200 chars for traceability
            if not clean_text:
                raise RuntimeError("Gemini returned an empty response")

            # Robust server-side backtick cleanup utility
            if clean_text.startswith("```json"):
                clean_text = clean_text[7:]
            elif clean_text.startswith("```"):
                clean_text = clean_text[3:]
            if clean_text.endswith("```"):
                clean_text = clean_text[:-3]
            clean_text = clean_text.strip()

            return GeminiResponse(raw_text=raw_text, json_data=json.loads(clean_text))

        except APIError as api_err:
            status_code = api_err.code
            logger.error("Gemini API request failed (status=%s): %s", status_code, api_err.message)
            if status_code is None or status_code in {408, 429} or status_code >= 500:
                raise RuntimeError("AI service temporarily unavailable; the task can be retried.") from api_err
            raise ValueError(f"Gemini rejected the request with status {status_code}.") from api_err
            
        except json.JSONDecodeError as json_err:
            logger.warning("Gemini returned a response that was not valid JSON")
            raise RuntimeError("Gemini returned an invalid JSON response") from json_err
            
        except Exception as exc:
            logger.critical(f"Unhandled pipeline failure in Gemini client sequence: {str(exc)}", exc_info=True)
            raise RuntimeError("Internal operational failure in AI service pipeline.") from exc
