from dataclasses import dataclass
import time


@dataclass
class ProgressState:
    pct: int
    stage: str
    updated_at: float


_PROGRESS_STORE: dict[tuple[str, str], ProgressState] = {}


def set_progress(user_id: str, action: str, pct: int, stage: str) -> None:
    clamped = max(0, min(100, int(pct)))
    _PROGRESS_STORE[(user_id, action)] = ProgressState(
        pct=clamped,
        stage=stage,
        updated_at=time.time(),
    )


def get_progress(user_id: str, action: str) -> dict[str, int | str]:
    state = _PROGRESS_STORE.get((user_id, action))
    if not state or (time.time() - state.updated_at) > 300:
        return {"pct": 0, "stage": "Starting..."}
    return {"pct": state.pct, "stage": state.stage}
