from unittest.mock import MagicMock
import hashlib

from fastapi.testclient import TestClient

from app.api.routes.auth import auth_service, AuthUnauthorizedError
from app.main import app
from app.api.routes import research


def test_research_download_requires_current_session(monkeypatch):
    def profile(token):
        if token != "fixture":
            raise AuthUnauthorizedError("Expired")
        return {"id": "test"}

    monkeypatch.setattr(auth_service, "get_profile", profile)
    fixture = b"Title,SQL\nSample,1\n"
    connect = MagicMock()
    query = connect.return_value.__enter__.return_value.execute
    query.return_value.fetchone.return_value = (fixture,)
    monkeypatch.setattr(auth_service, "postgres_url", "fixture")
    monkeypatch.setattr(research.psycopg, "connect", connect)
    monkeypatch.setattr(research, "STUDY_SHA256", hashlib.sha256(fixture).hexdigest())
    client = TestClient(app)
    url = "/api/v1/research/2027.csv"
    assert client.get(url).status_code == 401
    assert client.get(url, headers={"Authorization": "Bearer expired"}).status_code == 401
    connect.assert_not_called()
    result = client.get(url, headers={"Authorization": "Bearer fixture"})
    assert result.status_code == 200
    assert result.headers["cache-control"] == "private, no-store"
    assert result.headers["content-disposition"].startswith("attachment;")
    assert result.headers["content-type"].startswith("text/csv")
    assert result.content == fixture
    assert client.get(url).status_code == 401
    connect.assert_called_once()
    for missing in [None, (b"wrong edition",)]:
        query.return_value.fetchone.return_value = missing
        assert client.get(url, headers={"Authorization": "Bearer fixture"}).status_code == 503
