from __future__ import annotations

from fastapi.testclient import TestClient


def test_v1_chat_creates_task(app):
    with TestClient(app) as client:
        resp = client.post("/api/v1/chat", json={"message": "hello"})
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data["task_id"], str)
        assert data["task_id"]
        assert "assistant_text" in data

        task_id = data["task_id"]
        status = client.get(f"/api/v1/tasks/{task_id}")
        assert status.status_code == 200
        assert status.json()["task_id"] == task_id


def test_v1_permissions_roundtrip(app):
    with TestClient(app) as client:
        resp = client.get("/api/v1/settings/permissions")
        assert resp.status_code == 200

        update = client.put(
            "/api/v1/settings/permissions",
            json={
                "sandbox_mode": True,
                "allowed_permissions": ["READ_SCREEN"],
                "require_confirm_permissions": ["CONTROL_SCREEN"],
            },
        )
        assert update.status_code == 200
        body = update.json()
        assert body["sandbox_mode"] is True
        assert body["allowed_permissions"] == ["READ_SCREEN"]
        assert body["require_confirm_permissions"] == ["CONTROL_SCREEN"]

