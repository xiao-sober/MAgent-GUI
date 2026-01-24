from __future__ import annotations

from fastapi import APIRouter, Depends

from app.main.deps import get_state_manager
from app.schemas.state import AgentStateSnapshot
from app.state.manager import StateManager

router = APIRouter()


@router.get("/state", response_model=AgentStateSnapshot)
def get_state(state_manager: StateManager = Depends(get_state_manager)) -> AgentStateSnapshot:
    return state_manager.snapshot()
