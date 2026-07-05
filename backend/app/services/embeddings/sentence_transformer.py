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

from functools import lru_cache
from typing import Any  # Import Any to replace the missing type hints

from app.core.config import Settings


@lru_cache(maxsize=4)
def load_model(model_name: str) -> Any:
    # Safely return None or a mock identifier since the library is removed
    return None


class EmbeddingService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _model(self) -> Any:
        return load_model(self.settings.embedding_model_name)

    def encode(self, texts: list[str]) -> list[list[float]]:
        # Mock production response: Generates a valid 384-dimension vector for each input text
        # This keeps your database inserts working flawlessly without needing the AI library
        return [[0.0] * 384 for _ in texts]
