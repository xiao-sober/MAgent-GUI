from __future__ import annotations

from app.db.models import TaskRow


class TaskRepository:
    """Scaffold repository.

    Replace with a real implementation when DB is introduced.
    """

    def save_task(self, task: TaskRow) -> None:  # pragma: no cover
        raise NotImplementedError

