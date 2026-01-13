from __future__ import annotations

from fastapi import APIRouter, Request

from app.schemas.state import AgentStateSnapshot

router = APIRouter()


@router.get("/state", response_model=AgentStateSnapshot)
def get_state(request: Request) -> AgentStateSnapshot:
    state_store = request.app.state.state_store
    return state_store.snapshot()

