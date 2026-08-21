from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import utcnow
from app.models.atomic_memory import AtomicMemory
from app.models.chat_turn import ChatTurn
from app.models.manual_selection import ManualSelection
from app.models.memory_embedding import MemoryEmbedding
from app.models.memory_evidence import MemoryEvidence
from app.models.thread import MemoryThread
from app.models.thread_summary import ThreadSummary
from app.schemas.memory import ManualMemoryCreate, MemorySearchRequest
from app.services.embeddings.sentence_transformer import EmbeddingService
from app.services.llm.gemini import GeminiClient


@dataclass
class MemoryCandidate:
    title: str
    canonical_text: str
    structured_payload_json: dict[str, Any] | None
    normalized_text: str


class MemoryService:
    SIMILARITY_DUPLICATE_THRESHOLD = 0.95
    SIMILARITY_NEW_THRESHOLD = 0.80

    def __init__(self, db: Session, settings: Settings):
        self.db = db
        self.settings = settings
        self.embeddings = EmbeddingService(settings)
        self.llm = GeminiClient(settings)

    def get_latest_summary(self, thread_id: UUID) -> ThreadSummary | None:
        return self.db.scalar(select(ThreadSummary).where(ThreadSummary.thread_id == thread_id))

    def update_thread_summary(self, thread: MemoryThread) -> ThreadSummary:
        thread = self.db.scalar(select(MemoryThread).where(MemoryThread.id == thread.id).with_for_update()) or thread
        latest_summary = self.get_latest_summary(thread.id)
        turn_count = self.db.scalar(select(func.count()).select_from(ChatTurn).where(ChatTurn.thread_id == thread.id)) or 0
        recent_turns = self.db.scalars(
            select(ChatTurn)
            .where(ChatTurn.thread_id == thread.id)
            .order_by(desc(ChatTurn.created_at))
            .limit(1)
        ).all()
        recent_turns_text = [{"prompt": t.prompt_text, "reply": t.reply_text} for t in reversed(recent_turns)]

        prompt = (
            "You maintain a structured internal summary of an ongoing conversation thread. This summary is never shown to the user. Its only purpose is to give grounding context for a later step that extracts memories from highlighted text."
            "Return ONLY valid JSON in this exact shape, nothing else: { 'summary_text': string }"
        )
        context = {
            "thread_title": thread.title,
            "existing_summary": latest_summary.summary_text if latest_summary else "",
            "turn_count": turn_count,
            "recent_turns": recent_turns_text,
        }
        summary_text = context["existing_summary"]
        try:
            response = self.llm.generate(prompt, f"Context: {context}", temperature=0.2)
            if isinstance(response.json_data, dict):
                summary_text = str(response.json_data.get("summary_text", summary_text)).strip() or summary_text
            else:
                summary_text = response.raw_text.strip() or summary_text
        except Exception:
            summary_text = summary_text or thread.description or thread.title
        if not summary_text:
            summary_text = thread.description or thread.title

        if latest_summary is None:
            summary = ThreadSummary(thread_id=thread.id, summary_text=summary_text, version=1)
            self.db.add(summary)
        else:
            latest_summary.summary_text = summary_text
            latest_summary.version += 1
            summary = latest_summary
            self.db.add(summary)
            
        self.db.commit()
        self.db.refresh(summary)
        return summary

    def extract_candidates(self, thread_id: UUID, selected_text: str) -> list[MemoryCandidate]:
        thread = self.db.get(MemoryThread, thread_id)
        if thread is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
        summary = self.get_latest_summary(thread_id)
        system_prompt = (
            "You extract atomic memories from selected text using the thread summary as grounding. "
            "Return strict JSON array of candidates. Each item must include title, canonical_text, "
            "structured_payload_json."
        )
        user_prompt = f"Thread summary: {summary.summary_text if summary else ''}\nSelected text: {selected_text}"
        payload = []
        try:
            response = self.llm.generate(system_prompt, user_prompt, temperature=0.2)
            payload = response.json_data if isinstance(response.json_data, list) else []
        except Exception:
            payload = []
        candidates: list[MemoryCandidate] = []
        for item in payload:
            if not isinstance(item, dict):
                continue
            payload_json = item.get("structured_payload_json")
            if isinstance(payload_json, str):
                try:
                    payload_json = json.loads(payload_json)
                except Exception:
                    payload_json = None
            if not isinstance(payload_json, dict):
                payload_json = None
                
            candidates.append(
                MemoryCandidate(
                    title=str(item.get("title", "Memory")).strip()[:255],
                    canonical_text=str(item.get("canonical_text", selected_text)).strip(),
                    structured_payload_json=payload_json,
                    normalized_text=str(item.get("canonical_text", selected_text)).strip().lower(),
                )
            )
        # if not candidates:
        #     candidates.append(
        #         MemoryCandidate(
        #             memory_type="domain_fact",
        #             title="Selected memory",
        #             canonical_text=selected_text.strip(),
        #             embedding_text=selected_text.strip(),
        #             structured_payload_json=None,
        #             normalized_text=selected_text.strip().lower(),
        #             confidence=0.6,
        #             source_type="manual",
        #             importance_score=0.5,
        #         )
        #     )
        return candidates

    def compare_and_store(self, thread_id: UUID, user_id: UUID, source_selection_id: UUID | None, candidates: list[MemoryCandidate]) -> list[AtomicMemory]:
        self.db.scalar(select(MemoryThread).where(MemoryThread.id == thread_id).with_for_update())
        stored: list[AtomicMemory] = []
        
        # Phase 1: Algorithmic Routing
        batch_for_llm: list[tuple[int, MemoryCandidate, list[tuple[AtomicMemory, float]]]] = []
        decisions: dict[int, str] = {}
        candidate_vectors: dict[int, list[float]] = {}
        candidate_similar: dict[int, list[AtomicMemory]] = {}
        
        for idx, candidate in enumerate(candidates):
            exact_match = self.db.scalar(
                select(AtomicMemory)
                .where(AtomicMemory.user_id == user_id)
                .where(AtomicMemory.thread_id == thread_id)
                .where(AtomicMemory.status == "active")
                .where(AtomicMemory.normalized_text == candidate.normalized_text)
            )
            if exact_match is not None:
                decisions[idx] = "duplicate"
                continue
                
            vector = self.embeddings.encode([candidate.normalized_text])[0]
            candidate_vectors[idx] = vector
            
            similar = self.find_similar_memories(user_id, thread_id, vector)
            if not similar:
                decisions[idx] = "new_memory"
                candidate_similar[idx] = []
                continue
                
            candidate_similar[idx] = [mem for mem, score in similar]
            highest_score = similar[0][1]
            
            if highest_score > self.SIMILARITY_DUPLICATE_THRESHOLD:
                decisions[idx] = "duplicate"
            elif highest_score < self.SIMILARITY_NEW_THRESHOLD:
                decisions[idx] = "new_memory"
            else:
                batch_for_llm.append((idx, candidate, similar))

        # Phase 2: Batch LLM Decision
        if batch_for_llm:
            batch_decisions = self.decide_candidates_batch(batch_for_llm)
            decisions.update(batch_decisions)
            
        # Phase 3: Storage
        for idx, candidate in enumerate(candidates):
            decision = decisions.get(idx, "ignore")
            if decision in {"duplicate", "ignore", "contradiction"}:
                continue
                
            vector = candidate_vectors.get(idx)
            if vector is None:
                vector = self.embeddings.encode([candidate.normalized_text])[0]
                
            similar_memories = candidate_similar.get(idx, [])
            
            memory = self._upsert_memory(thread_id, user_id, candidate, vector, source_selection_id, similar_memories, decision)
            stored.append(memory)
            
        return stored

    def find_similar_memories(self, user_id: UUID, thread_id: UUID, query_vector: list[float], limit: int = 5) -> list[tuple[AtomicMemory, float]]:
        distance = MemoryEmbedding.vector.cosine_distance(query_vector)
        stmt = (
            select(AtomicMemory, distance.label("distance"))
            .join(MemoryEmbedding, MemoryEmbedding.memory_id == AtomicMemory.id)
            .where(AtomicMemory.user_id == user_id)
            .where(AtomicMemory.thread_id == thread_id)
            .where(AtomicMemory.status == "active")
            .order_by(distance)
            .limit(limit)
        )
        results = self.db.execute(stmt).all()
        return [(memory, max(0.0, 1.0 - float(dist or 0.0))) for memory, dist in results]

    def decide_candidates_batch(self, batch: list[tuple[int, MemoryCandidate, list[tuple[AtomicMemory, float]]]]) -> dict[int, str]:
        if not batch:
            return {}
        system_prompt = (
            "You classify multiple candidate atomic memories against existing memories in a single batch.\n"
            "Return strict JSON object mapping candidate ID (string) to decision.\n"
            "Allowed decisions: new_memory, update_existing, merge, contradiction, ignore.\n"
            "Do NOT return duplicate, we handle exact duplicates prior. Choose new_memory if unrelated."
        )
        user_prompt_data = {}
        for idx, candidate, existing in batch:
            user_prompt_data[str(idx)] = {
                "candidate": candidate.__dict__,
                "existing_memories": [
                    {
                        "id": str(memory.id),
                        "title": memory.title,
                        "canonical_text": memory.canonical_text,
                        "similarity_score": score
                    }
                    for memory, score in existing
                ]
            }
            
        try:
            response = self.llm.generate(system_prompt, json.dumps(user_prompt_data, ensure_ascii=False), temperature=0.1)
            results = {}
            if isinstance(response.json_data, dict):
                for k, v in response.json_data.items():
                    decision = str(v).strip().lower()
                    if decision in {"new_memory", "update_existing", "merge", "contradiction", "ignore"}:
                        results[int(k)] = decision
                    else:
                        results[int(k)] = "new_memory"
            
            # Fill missing with new_memory safely
            for idx, _, _ in batch:
                if idx not in results:
                    results[idx] = "new_memory"
            return results
        except Exception:
            return {idx: "new_memory" for idx, _, _ in batch}

    def decide_candidate(self, candidate: MemoryCandidate, existing: list[AtomicMemory]) -> str:
        system_prompt = (
            "You classify a candidate atomic memory against existing memories. "
            "Return strict JSON with key decision. Allowed values: new_memory, duplicate, update_existing, merge, contradiction, ignore."
        )
        user_prompt = {
            "candidate": candidate.__dict__,
            "existing_memories": [
                {
                    "id": str(memory.id),
                    "title": memory.title,
                    "canonical_text": memory.canonical_text,
                    "normalized_text": memory.normalized_text,
                }
                for memory in existing
            ],
        }
        try:
            response = self.llm.generate(system_prompt, json.dumps(user_prompt, ensure_ascii=False), temperature=0.1)
            if isinstance(response.json_data, dict):
                decision = str(response.json_data.get("decision", "new_memory")).strip().lower()
                if decision in {"new_memory", "duplicate", "update_existing", "merge", "contradiction", "ignore"}:
                    return decision
        except Exception:
            return "new_memory"
        return "new_memory"

    def _upsert_memory(
        self,
        thread_id: UUID,
        user_id: UUID,
        candidate: MemoryCandidate,
        vector: list[float],
        source_selection_id: UUID | None,
        existing: list[AtomicMemory],
        decision: str,
    ) -> AtomicMemory:
        existing_memory = existing[0] if existing else None
        now = utcnow()
        if decision == "update_existing" and existing_memory is not None:
            existing_memory.canonical_text = candidate.canonical_text
            existing_memory.structured_payload_json = candidate.structured_payload_json
            existing_memory.normalized_text = candidate.normalized_text
            existing_memory.last_updated_at = now
            existing_memory.current_version += 1
            memory = existing_memory
        elif decision == "merge" and existing_memory is not None:
            existing_memory.canonical_text = f"{existing_memory.canonical_text}\n{candidate.canonical_text}".strip()
            existing_memory.normalized_text = f"{existing_memory.normalized_text} {candidate.normalized_text}".strip()
            existing_memory.current_version += 1
            existing_memory.last_updated_at = now
            memory = existing_memory
            memory = existing_memory
        else:
            memory = AtomicMemory(
                thread_id=thread_id,
                user_id=user_id,
                title=candidate.title,
                canonical_text=candidate.canonical_text,
                structured_payload_json=candidate.structured_payload_json,
                normalized_text=candidate.normalized_text,
                status="active",
                first_seen_at=now,
                last_updated_at=now,
                current_version=1,
            )
            self.db.add(memory)
            self.db.flush()
        self.db.flush()
        if memory.embedding is None:
            memory.embedding = MemoryEmbedding(memory_id=memory.id, embedding_model=self.settings.embedding_model_name, vector=vector)
        else:
            memory.embedding.embedding_model = self.settings.embedding_model_name
            memory.embedding.vector = vector
        if source_selection_id is not None:
            self.db.add(
                MemoryEvidence(
                    memory_id=memory.id,
                    source_type="manual_selection",
                    source_selection_id=source_selection_id,
                    evidence_excerpt=candidate.canonical_text[:500],
                )
            )
        self.db.commit()
        self.db.refresh(memory)
        return memory

    def ingest_manual_selection(self, selection: ManualSelection) -> list[AtomicMemory]:
        candidates = self.extract_candidates(selection.thread_id, selection.selected_text)
        return self.compare_and_store(selection.thread_id, selection.user_id, selection.id, candidates)

    def create_manual_memory(self, thread_id: UUID, user_id: UUID, payload: ManualMemoryCreate) -> AtomicMemory:
        title = payload.title.strip()
        content = payload.content.strip()
        if not title or not content:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Title and content are required")

        thread = self.db.scalar(
            select(MemoryThread)
            .where(MemoryThread.id == thread_id)
            .where(MemoryThread.user_id == user_id)
        )
        if thread is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")

        normalized_text = " ".join(content.split()).casefold()
        duplicate = self.db.scalar(
            select(AtomicMemory)
            .where(AtomicMemory.thread_id == thread_id)
            .where(AtomicMemory.user_id == user_id)
            .where(AtomicMemory.status == "active")
            .where(AtomicMemory.normalized_text == normalized_text)
        )
        if duplicate is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A memory with this content already exists")

        vector = self.embeddings.encode([normalized_text])[0]
        candidate = MemoryCandidate(
            title=title,
            canonical_text=content,
            structured_payload_json={"source": "manual"},
            normalized_text=normalized_text,
        )
        return self._upsert_memory(thread_id, user_id, candidate, vector, None, [], "new_memory")

    def ingest_chat_turn(self, turn: ChatTurn) -> ThreadSummary:
        thread = self.db.get(MemoryThread, turn.thread_id)
        if thread is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
        return self.update_thread_summary(thread)

    # def search(self, request: MemorySearchRequest, user_id: UUID):
    #     query_vector = self.embeddings.encode([request.query])[0]
    #     distance = MemoryEmbedding.vector.cosine_distance(query_vector)
    #     stmt = (
    #         select(AtomicMemory, distance.label("distance"))
    #         .join(MemoryEmbedding, MemoryEmbedding.memory_id == AtomicMemory.id)
    #         .where(AtomicMemory.user_id == user_id)
    #     )
    #     if request.thread_id is not None:
    #         stmt = stmt.where(AtomicMemory.thread_id == request.thread_id)
    #     if request.memory_type is not None:
    #         stmt = stmt.where(AtomicMemory.memory_type == request.memory_type)
    #     stmt = stmt.where(AtomicMemory.status == "active").order_by(distance).limit(min(request.limit * 5, 50))
    #     results = []
    #     now = utcnow()
    #     for memory, distance_value in self.db.execute(stmt).all():
    #         similarity = max(0.0, 1.0 - float(distance_value or 0.0))
    #         age_hours = max(0.0, (now - memory.last_updated_at).total_seconds() / 3600.0)
    #         recency = 1.0 / (1.0 + age_hours / 24.0)
    #         importance = float(memory.importance_score or 0.0)
    #         score = round((similarity * 0.65) + (recency * 0.2) + (importance * 0.15), 4)
    #         results.append({"memory": memory, "score": score})
    #     results.sort(key=lambda item: item["score"], reverse=True)
    #     results = results[: request.limit]
    #     return results
