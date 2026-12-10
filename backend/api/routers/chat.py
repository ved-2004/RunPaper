"""
routers/chat.py

POST /api/papers/{paper_id}/chat  — live chat turn
"""
from __future__ import annotations

import logging
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from api.services import papers_db
from api.services import llm_service
from api.routers.auth import get_current_user
from api.models.user import User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/papers", tags=["chat"])


# ── Request / response models ─────────────────────────────────────────────────

class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=6000)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)
    mode: Literal["direct", "socratic"] = "direct"


class CodeRef(BaseModel):
    file: str
    ref: str
    description: str


class Citation(BaseModel):
    page: Optional[int] = None
    quote: Optional[str] = None


class ChatResponse(BaseModel):
    answer: str
    code_refs: list[CodeRef] = Field(default_factory=list)
    flowchart_refs: list[str] = Field(default_factory=list)
    follow_up: Optional[str] = None
    citations: list[Citation] = Field(default_factory=list)


class ExplainRequest(BaseModel):
    item_type: Literal["flowchart_node", "equation", "hyperparameter", "code_annotation"]
    item_label: str = Field(min_length=1, max_length=500)
    item_content: str = Field(min_length=1, max_length=6000)
    item_context: Optional[str] = Field(default=None, max_length=6000)
    paper_title: Optional[str] = Field(default=None, max_length=500)
    extraction_summary: Optional[str] = Field(default=None, max_length=12000)


class ExplainResponse(BaseModel):
    explanation: str


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post("/{paper_id}/explain", summary="Get an AI explanation for a specific item")
async def explain(
    paper_id: str,
    req: ExplainRequest,
    current_user: User = Depends(get_current_user),
) -> ExplainResponse:
    row = await papers_db.get_paper(paper_id, current_user.id)
    if not row:
        raise HTTPException(status_code=404, detail="Paper not found")

    result = await llm_service.explain(
        item_type=req.item_type,
        item_label=req.item_label,
        item_content=req.item_content,
        item_context=req.item_context,
        paper_title=req.paper_title,
        extraction_summary=req.extraction_summary,
    )

    return ExplainResponse(explanation=result.get("explanation", ""))


@router.post("/{paper_id}/chat", summary="Send a chat message about the paper")
async def chat(
    paper_id: str,
    req: ChatRequest,
    current_user: User = Depends(get_current_user),
) -> ChatResponse:
    row = await papers_db.get_paper(paper_id, current_user.id)
    if not row:
        raise HTTPException(status_code=404, detail="Paper not found")
    if row.get("status") != "complete":
        raise HTTPException(status_code=400, detail="Paper analysis is not complete yet")

    extraction    = row.get("extraction_json") or {}
    code_scaffold = row.get("code_scaffold_json") or {}
    flowchart     = row.get("flowchart_json")

    if not extraction or not code_scaffold:
        raise HTTPException(status_code=400, detail="Paper data incomplete")

    result = await llm_service.chat(
        message=req.message,
        history=[m.model_dump() for m in req.history],
        mode=req.mode,
        extraction=extraction,
        code_scaffold=code_scaffold,
        flowchart=flowchart,
        analysis_id=row.get("analysis_id"),
    )

    citations = []
    for c in result.get("citations", []) or []:
        if isinstance(c, dict):
            try:
                citations.append(Citation(page=int(c["page"]) if c.get("page") is not None else None,
                                          quote=str(c.get("quote") or "")[:500] or None))
            except (TypeError, ValueError):
                continue

    return ChatResponse(
        answer=result.get("answer", ""),
        code_refs=[CodeRef(**r) for r in result.get("code_refs", []) if isinstance(r, dict)],
        flowchart_refs=result.get("flowchart_refs", []),
        follow_up=result.get("follow_up"),
        citations=citations,
    )
