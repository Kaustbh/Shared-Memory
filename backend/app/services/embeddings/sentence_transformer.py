# from __future__ import annotations

# from functools import lru_cache

# # from sentence_transformers import SentenceTransformer

# from app.core.config import Settings


# @lru_cache(maxsize=4)
# def load_model(model_name: str) -> SentenceTransformer:
#     return SentenceTransformer(model_name)


# class EmbeddingService:
#     def __init__(self, settings: Settings):
#         self.settings = settings

#     def _model(self) -> SentenceTransformer:
#         return load_model(self.settings.embedding_model_name)

#     def encode(self, texts: list[str]) -> list[list[float]]:
#         vectors = self._model().encode(texts, normalize_embeddings=True)
#         return [vector.tolist() for vector in vectors]

from __future__ import annotations
import os
from functools import lru_cache
from typing import Any
from app.core.config import Settings

# Detect if we are in the cloud (Render) or running locally
IS_RENDER = os.getenv("RENDER", "false").lower() == "true"

if not IS_RENDER:
    # Only import the heavy machine learning library on your local laptop worker
    from sentence_transformers import SentenceTransformer
else:
    SentenceTransformer = None


@lru_cache(maxsize=4)
def load_model(model_name: str) -> Any:
    if IS_RENDER or SentenceTransformer is None:
        return None
    return SentenceTransformer(model_name, device='cpu')


class EmbeddingService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _model(self) -> Any:
        return load_model(self.settings.embedding_model_name)

    def encode(self, texts: list[str]) -> list[list[float]]:
        # Guard rail: This code block should never execute on Render anyway
        if IS_RENDER:
            raise RuntimeError("Embeddings should only be processed by the local Celery worker!")
            
        # Your actual, real vector embedding generation on your laptop
        vectors = self._model().encode(texts, normalize_embeddings=True)
        return [vector.tolist() for vector in vectors]

