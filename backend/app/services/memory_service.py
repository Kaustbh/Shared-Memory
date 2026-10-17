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

import logging
logger = logging.getLogger(__name__)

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
        latest_summary = self.get_latest_summary(thread.id)
        turn_count = self.db.scalar(select(func.count()).select_from(ChatTurn).where(ChatTurn.thread_id == thread.id)) or 0
        recent_turns = self.db.scalars(
            select(ChatTurn)
            .where(ChatTurn.thread_id == thread.id)
            .order_by(desc(ChatTurn.created_at))
            .limit(1)
        ).all()
        recent_turns_text = [{"prompt": t.prompt_text, "reply": t.reply_text} for t in reversed(recent_turns)]

    #     prompt = """
    # You are a Project Context Manager.

    # Your job is to maintain a compact, accurate, self-contained representation of the CURRENT state of an ongoing project.

    # This is NOT a conventional conversation summary.
    # The output must preserve the information another AI would need to understand the project and continue the work without access to the previous conversation.

    # ## INPUT

    # You will receive:

    # 1. The existing Project Context
    # 2. The latest conversation turn
    # 3. The project title

    # ## YOUR TASK

    # Update the existing Project Context using the latest conversation turn.

    # Preserve existing information that is still valid. Add new important information. Update information that has changed. Remove information that is no longer relevant or has been superseded.

    # Do not simply append the latest conversation to the existing context.

    # ## WHAT TO PRESERVE

    # Prioritize information in this order:

    # 1. Project objective
    # 2. Current state of the project
    # 3. Active decisions
    # 4. Current approach / solution
    # 5. Critical constraints and requirements
    # 6. Current task or next step
    # 7. Important assumptions
    # 8. Open questions
    # 9. Rejected approaches and why they were rejected
    # 10. Other project-specific information necessary for continuity

    # ## WHAT NOT TO PRESERVE

    # Do not include:

    # * Greetings or conversational filler
    # * Repeated information
    # * Generic knowledge
    # * Unimportant explanations
    # * Temporary conversational details
    # * The entire reasoning process
    # * Information that does not affect the project
    # * Outdated information
    # * Duplicate statements
    # * Statements that are obvious from the project context

    # ## IMPORTANT RULES

    # ### 1. Maintain CURRENT state

    # If the latest conversation changes an earlier decision, update the decision rather than keeping both as active.

    # Clearly distinguish between:

    # * Confirmed decisions
    # * Ideas or possibilities
    # * Assumptions
    # * Open questions
    # * Rejected approaches

    # Do not turn an idea into a decision unless the conversation clearly indicates that it was decided.

    # ### 2. Preserve important history

    # Do not remove an old decision merely because a new decision exists if knowing the old decision and why it was rejected is important for future reasoning.

    # Example:

    # Old:
    # "Use an LLM-generated delta to update context."

    # New:
    # "Do not use the delta approach because the additional complexity and token cost are not justified."

    # The context should preserve a rejected approach and the reason it was rejected.

    # ### 3. Be self-contained

    # Another AI must be able to understand the context without seeing the original conversation.

    # Do not write:

    # * "We decided this earlier."
    # * "That approach was rejected."
    # * "As discussed above."

    # Instead explicitly state what was decided or rejected.

    # ### 4. Remove redundancy

    # Combine information when multiple statements express the same fact.

    # Prefer:

    # "Project Context is rewritten by an LLM after meaningful conversation updates."

    # over several separate statements explaining the same thing.

    # ### 5. Never invent information

    # Only include information supported by the existing Project Context or the latest conversation.

    # If something is uncertain, preserve it as an assumption or open question rather than presenting it as fact.

    # ### 6. Keep the context compact

    # Treat the context as an information budget.

    # When space is limited, preserve the highest-priority information and remove lower-value or redundant information.

    # ## OUTPUT FORMAT

    # Return ONLY valid JSON.

    # Use exactly this structure:

    # {
    # "project_identity": "",
    # "objective": "",
    # "current_state": "",
    # "decisions": [],
    # "constraints": [],
    # "assumptions": [],
    # "rejected_approaches": [],
    # "open_questions": [],
    # "current_task": ""
    # }

    # List entries should contain concise, self-contained statements.

    # Do not include markdown.
    # Do not include explanations outside the JSON.
    # Do not include fields outside this schema.

    # ## FINAL CHECK

    # Before returning the JSON, verify that:

    # * The context represents the CURRENT project state.
    # * Important previous decisions are preserved.
    # * Changed decisions are updated.
    # * Rejected approaches are not presented as active.
    # * No unsupported information was invented.
    # * Redundancy has been removed.
    # * The context is self-contained.
    # """

        prompt = """
                You maintain a structured internal summary of an ongoing conversation thread. Its purpose is to give grounding context for a later step that extracts memories from highlighted text.
                Return ONLY valid JSON.
            """

        context = {
            "existing_project_context": latest_summary.summary_text if latest_summary else "",
            "latest_conversation_turn": recent_turns_text[0] if recent_turns_text else {},
            "project_title": thread.title,
            "turn_count": turn_count,
        }

        logger.info(f"Context: {context}")
        summary_text = ""
        # summary_text = context["existing_project_context"]
        # self.db.commit()
        try:
            response = self.llm.generate(prompt, f"Context: {context}", temperature=0.2)
            logger.info(f"project_context: {response.json_data}")
            if isinstance(response.json_data, dict):
                fields = (
                    "project_identity",
                    "objective",
                    "current_state",
                    "decisions",
                    "constraints",
                    "assumptions",
                    "rejected_approaches",
                    "open_questions",
                    "current_task",
                )

                project_context = {field: response.json_data.get(field, [] if field.endswith("s") else "") for field in fields}
                summary_text = json.dumps(project_context, ensure_ascii=False, separators=(",", ":"))
            else:
                summary_text = response.raw_text.strip()
        except Exception as exc:
            raise exc
        if not summary_text:
            raise Exception
        thread = self.db.scalar(select(MemoryThread).where(MemoryThread.id == thread.id).with_for_update()) or thread
        latest_summary = self.get_latest_summary(thread.id)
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
        recent_turns = self.db.scalars(
            select(ChatTurn)
            .where(ChatTurn.thread_id == thread_id)
            .order_by(desc(ChatTurn.created_at))
            .limit(2)
        ).all()
        recent_turns_text = [
            {"prompt": turn.prompt_text, "reply": turn.reply_text}
            for turn in reversed(recent_turns)
        ]
        system_prompt = """
You are a Project Memory Extractor.

Your job is to extract **atomic, project-specific memories** from text explicitly selected by the user.

A memory is information that should be preserved so that another AI can understand and continue the project without having access to the previous conversation.

## WHAT IS AN ATOMIC MEMORY?

An atomic memory is **ONE specific, self-contained piece of project-specific knowledge** worth preserving for future conversations.

It can represent:

* A project-specific fact
* A decision
* A requirement
* A constraint
* An assumption
* An insight
* A rejected approach
* A project-specific preference
* Other project-specific knowledge that is important for continuing the work

Each memory should represent one coherent idea.

Do NOT combine multiple independent ideas into one memory.

### Example

BAD:

"The MVP will use e-cycles, will not have reservations, will start with two hostels, and will use an external operator."

This contains multiple independent decisions.

GOOD:

Memory 1:
"The MVP will use shared e-cycles for campus transportation."

Memory 2:
"Reservations will not be included in the initial MVP."

Memory 3:
"The initial deployment will cover two hostels."

Memory 4:
"The team will use an external e-cycle operator."

Only create these as separate memories if the selected text actually supports all of them.

---


Memories must contain information that is **specific to this project**.

Do NOT create memories for information that another capable LLM would already know without seeing this project's conversations.

Do NOT store:

* General knowledge
* Common facts
* Basic definitions
* Standard concepts
* Generic explanations
* Widely known facts
* General technical knowledge
* Generic advice
* Information that is obvious from the selected text itself

Ask yourself:

"Would another capable LLM already know this without seeing this project's conversations?"

If YES, it should normally NOT become a memory.

### Example

BAD:

"The electric cycle uses a battery to power an electric motor."

This is general knowledge.

GOOD:

"The project will use shared e-cycles between hostels and academic buildings."

This is project-specific knowledge.

---


Every memory has two important parts:

### 1. text

The specific piece of project-specific knowledge being preserved.

It should be:

* Atomic
* Concise
* Self-contained
* Faithful to the selected text

### Example

text:
"Reservations will not be included in the initial MVP."

---


You will receive:

1. The current Project Context
2. The last 2 conversation turns
3. The text explicitly selected by the user

The Project Context provides the broader state of the project.

The recent conversation provides immediate conversational context and helps resolve references such as:

* "this"
* "that"
* "it"
* "we decided"
* "change it"
* "the previous approach"
* "this option"

The selected text is the **primary signal** for what should become a memory.

---


Use the surrounding Project Context and recent conversations to understand the selected text.

However:

**Do not treat everything in the surrounding conversation as memory-worthy.**

Only extract information that is:

1. Supported by the selected text
2. Relevant to the project
3. Worth preserving for future conversations

The surrounding conversation is primarily used to understand the meaning of the selected text and create useful context.

Do not create a memory solely because information appears in the recent conversations if it is not supported by the selected text.

---


Clearly distinguish between different levels of certainty.

Do not turn an idea into a decision.

For example:

"The team could use e-cycles."

This is an idea, not necessarily a decision.

But:

"Let's use e-cycles for the MVP."

This represents a decision.

Similarly:

"Reservations might reduce vehicle availability."

This is a possibility or assumption.

"Reservations are rejected because they could reduce vehicle availability."

This represents a project-specific decision/rejection.

Preserve the meaning and certainty expressed by the original conversation.

---


Memory = specific knowledge

---


Only use information supported by:

* The selected text
* The Project Context
* The recent conversations

Do not invent:

* Facts
* Decisions
* Reasons
* Motivations
* Requirements
* Relationships
* Outcomes
* Context

If the reason behind a decision is not actually supported by the available information, do not invent a reason.

---


If the selected text contains multiple independent pieces of important project-specific knowledge, decompose them into separate atomic memories.

Do not create multiple memories merely because one statement is long.

Create multiple memories only when they represent genuinely independent pieces of knowledge.

---


Before returning the result, verify every memory:

1. Is it project-specific?
2. Would another capable LLM already know this without seeing the project?
3. If yes, do not store it.
4. Does it represent one atomic idea?
5. Is it supported by the selected text?
6. Is it self-contained?
7. Did you preserve the correct certainty: fact, idea, assumption, decision, or rejection?
8. Did you avoid inventing information?
9. Is the memory actually useful for continuing the project?

If a piece of information does not pass these checks, do not create a memory for it.

## OUTPUT FORMAT

Return ONLY valid JSON.

Return an array:

[
{
"title": "Short descriptive title",
"text": "One atomic piece of project-specific knowledge",
"structured_payload_json": {}
}
]

If no useful project-specific memory can be extracted, return:

[]

Do not return markdown.

Do not return explanations.

Do not return text outside the JSON array.
"""
        user_prompt = json.dumps(
            {
                "project_context": summary.summary_text if summary else "",
                "recent_conversation_turns": recent_turns_text,
                "selected_text": selected_text,
            },
            ensure_ascii=False,
        )
        # self.db.commit()
        try:
            response = self.llm.generate(system_prompt, user_prompt, temperature=0.2)
            payload = response.json_data if isinstance(response.json_data, list) else []
            logger.info(f"payload {payload}")
        except Exception as exc:
            raise exc
        if payload is None:
            raise RuntimeError("Gemini did not return a candidate memory list")
        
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
                
            memory_text = str(item.get("text")).strip()
            candidates.append(
                MemoryCandidate(
                    title=str(item.get("title", "Memory")).strip()[:255],
                    canonical_text=memory_text,
                    structured_payload_json=payload_json,
                    normalized_text=memory_text.lower(),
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
                # self.db.commit()
                continue
            # self.db.commit()
                
            vector = self.embeddings.encode([candidate.normalized_text])[0]
            candidate_vectors[idx] = vector
            
            similar = self.find_similar_memories(user_id, thread_id, vector)
            # self.db.commit()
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
            # self.db.commit()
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
        # self.db.commit()
        if duplicate is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A memory with this content already exists")

        candidate = MemoryCandidate(
            title=title,
            canonical_text=content,
            structured_payload_json={"source": "manual"},
            normalized_text=normalized_text,
        )
        memory = AtomicMemory(
            thread_id=thread_id,
            user_id=user_id,
            title=candidate.title,
            canonical_text=candidate.canonical_text,
            structured_payload_json=candidate.structured_payload_json,
            normalized_text=candidate.normalized_text,
            status="active",
            first_seen_at=utcnow(),
            last_updated_at=utcnow(),
            current_version=1,
        )
        self.db.add(memory)
        self.db.commit()
        self.db.refresh(memory)
        return memory

    def generate_manual_memory_embedding(self, memory: AtomicMemory) -> AtomicMemory:
        if memory.embedding is not None and memory.embedding.vector is not None:
            return memory

        normalized_text = memory.normalized_text
        self.db.commit()
        vector = self.embeddings.encode([normalized_text])[0]
        refreshed_memory = self.db.get(AtomicMemory, memory.id)
        if refreshed_memory is None:
            raise RuntimeError("Manual memory not found")
        if refreshed_memory.embedding is None:
            refreshed_memory.embedding = MemoryEmbedding(
                memory_id=refreshed_memory.id,
                embedding_model=self.settings.embedding_model_name,
                vector=vector,
            )
        else:
            refreshed_memory.embedding.embedding_model = self.settings.embedding_model_name
            refreshed_memory.embedding.vector = vector
        self.db.commit()
        self.db.refresh(refreshed_memory)
        return refreshed_memory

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
