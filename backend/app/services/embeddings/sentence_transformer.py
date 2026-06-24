from __future__ import annotations

from functools import lru_cache

from sentence_transformers import SentenceTransformer

from app.core.config import Settings


@lru_cache(maxsize=4)
def load_model(model_name: str) -> SentenceTransformer:
    return SentenceTransformer(model_name)


class EmbeddingService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _model(self) -> SentenceTransformer:
        return load_model(self.settings.embedding_model_name)

    def encode(self, texts: list[str]) -> list[list[float]]:
        vectors = self._model().encode(texts, normalize_embeddings=True)
        return [vector.tolist() for vector in vectors]
