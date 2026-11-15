from __future__ import annotations

import json
import logging
import random
from enum import Enum
from dataclasses import dataclass
from typing import Any, Dict, Type, TypeVar, List
from pydantic import BaseModel, Field, Field

# Correctly import ONLY the new modern Google GenAI SDK
from google import genai
from google.genai import types
from google.genai.errors import APIError

from app.core.config import Settings

logger = logging.getLogger(__name__)

# Use Generic Type bound for Pydantic Schema mapping
T = TypeVar("T", bound=BaseModel)

class ProjectSummarySchema(BaseModel):
    project_identity: str = Field(default="", description="The identity or name details of the project.")
    objective: str = Field(default="", description="The primary goal or objective.")
    current_state: str = Field(default="", description="The present status of the development or process.")
    decisions: List[str] = Field(default_factory=list, description="List of engineering or design decisions made.")
    constraints: List[str] = Field(default_factory=list, description="List of strict boundaries, limitations, or restrictions.")
    assumptions: List[str] = Field(default_factory=list, description="List of baseline assumptions taken.")
    rejected_approaches: List[str] = Field(default_factory=list, description="List of alternatives considered but dropped.")
    open_questions: List[str] = Field(default_factory=list, description="List of unresolved questions or tickets.")
    current_task: str = Field(default="", description="The active task being addressed right now.")

class MemoryItem(BaseModel):
    title: str = Field(description="Short descriptive title of the memory.")
    text: str = Field(description="One atomic piece of project-specific knowledge.")
    structured_payload_json: Dict[str, Any] = Field(
        default_factory=dict, 
        description="Optional structured metadata context as a key-value dictionary mapping."
    )

class MemoryExtractorSchema(BaseModel):
    memories: List[MemoryItem] = Field(default_factory=list, description="Array of extracted atomic memories.")

class DecisionType(str, Enum):
    NEW_MEMORY = "new_memory"
    UPDATE_EXISTING = "update_existing"
    MERGE = "merge"
    CONTRADICTION = "contradiction"
    IGNORE = "ignore"

# Enforces a clean, mapped schema dictionary layout natively at the SDK layer
class BatchDecisionSchema(BaseModel):
    decisions: Dict[str, DecisionType] = Field(
        description="A dictionary mapping the candidate ID string to its classified decision."
    )

@dataclass
class GeminiResponse:
    raw_text: str
    json_data: dict[str, Any] | list[Any] | None


class GeminiClient:
    def __init__(self, settings: Settings):
        self.settings = settings
        
        # Clean and store all valid, non-empty keys
        valid_keys = [
            key.strip() for key in [
                self.settings.gemini_api_key1,
                self.settings.gemini_api_key2,
                self.settings.gemini_api_key3
            ] if key and key.strip()
        ]
        
        if not valid_keys:
            raise RuntimeError("Gemini pipeline initialization failed: No valid API keys provided.")

        # 2. FIX: Initialize client instances ONCE at startup to preserve connection pooling
        # These clients are thread-safe and can handle multi-user concurrent traffic smoothly.
        self._client_pool: List[genai.Client] = [
            genai.Client(api_key=key) for key in valid_keys
        ]

    def _get_random_client(self) -> genai.Client:
        """
        Randomly selects a client from the pool for load balancing and key rotation.
        """
        if not self._client_pool:
            raise RuntimeError("Gemini client pool is empty; cannot select a client.")
        return random.choice(self._client_pool)

    def generate(
        self, 
        system_prompt: str, 
        context_data: dict, 
        temperature: float = 0.2,
    ) -> ProjectSummarySchema:
        """
        Executes structural content generation with dynamic key rotation and fallback handling.
        """
        client = self._get_random_client()
        user_prompt = f"Context: {json.dumps(context_data, ensure_ascii=False)}"
        # Define configuration safely using server-side constraints
        config_args = types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=ProjectSummarySchema,
        )

        try:
            response = client.models.generate_content(
                model=self.settings.gemini_model_name,
                contents=[user_prompt],
                config=config_args,
            )
            
            if response.parsed:
                    return response.parsed
                
            raise RuntimeError("Gemini failed to populate the parsed schema.")
        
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

    def extract_memories(
            self, 
            system_prompt: str, 
            user_prompt: str, 
            temperature: float = 0.2,
        ) -> MemoryExtractorSchema:
            """
            Executes structural content generation with dynamic key rotation and fallback handling.
            """
            client = self._get_random_client()
            # Define configuration safely using server-side constraints
            config_args = types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=temperature,
                response_mime_type="application/json",
                response_schema=MemoryExtractorSchema,
            )
    
            try:
                response = client.models.generate_content(
                    model=self.settings.gemini_model_name,
                    contents=[user_prompt],
                    config=config_args,
                )
                
                if response.parsed:
                        return response.parsed
                    
                raise RuntimeError("Gemini failed to populate the parsed schema.")
            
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

    def decide_batch_routing(
        self, 
        system_prompt: str, 
        user_prompt: str, 
        temperature: float = 0.2,
    ) -> BatchDecisionSchema:
        """
        Executes structural content generation with dynamic key rotation and fallback handling.
        """
        client = self._get_random_client()
        # Define configuration safely using server-side constraints
        config_args = types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=BatchDecisionSchema,
        )

        try:
            response = client.models.generate_content(
                model=self.settings.gemini_model_name,
                contents=[user_prompt],
                config=config_args,
            )
            
            if response.parsed:
                    return response.parsed
                
            raise RuntimeError("Gemini failed to populate the parsed schema.")
        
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

