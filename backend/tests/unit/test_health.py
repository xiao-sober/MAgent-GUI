from __future__ import annotations

from fastapi.testclient import TestClient


def test_health_endpoint(app):
    with TestClient(app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        assert resp.json()["status"] == "ok"


def test_state_endpoint_empty(app):
    with TestClient(app) as client:
        resp = client.get("/api/state")
        assert resp.status_code == 200
        data = resp.json()
        assert data["active_task_id"] is None
