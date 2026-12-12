from copy import copy

from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient
import pytest
from starlette.middleware import Middleware

from app.core.config import Settings
from app.main import app
from app.services.usage_store import UsageStore


ORIGINS = [
    "https://datawithpranjal.com", "https://www.datawithpranjal.com",
    "https://thedatafoundry.in",
]


@pytest.fixture
def explicit_origin_client():
    # Exercise the actual app/CORS stack with a proposed explicit configuration,
    # without changing production defaults or mutating the shared test app.
    settings = Settings(_env_file=None, backend_cors_origins=ORIGINS)
    isolated = copy(app)
    isolated.middleware_stack = None
    isolated.user_middleware = [
        Middleware(item.cls, **{
            **item.kwargs,
            "allow_origins": settings.backend_cors_origins,
            "allow_origin_regex": None,
        }) if item.cls is CORSMiddleware else item
        for item in app.user_middleware
    ]
    return TestClient(isolated)


@pytest.mark.parametrize("origin", ORIGINS)
def test_explicit_cors_allows_three_serving_origins_without_granting_auth(explicit_origin_client, origin):
    response = explicit_origin_client.options("/api/v1/auth/me", headers={
        "Origin": origin, "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"
    denied = explicit_origin_client.get("/api/v1/auth/me", headers={"Origin": origin})
    assert denied.status_code == 401
    assert "location" not in denied.headers


@pytest.mark.parametrize("origin", [
    "https://www.thedatafoundry.in",  # Redirect-only: do not grant app-origin CORS.
    "https://evil.example", "https://thedatafoundry.in.evil.example",
    "https://thedatafoundry.in@evil.example", "https://preview.thedatafoundry.in",
    "https://www.thedatafoundry.in:444", "http://thedatafoundry.in", "null",
])
def test_explicit_cors_rejects_unapproved_origins(explicit_origin_client, origin):
    response = explicit_origin_client.options("/api/v1/auth/me", headers={
        "Origin": origin, "Access-Control-Request-Method": "GET",
    })
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("origin", [*ORIGINS, "https://www.thedatafoundry.in"])
def test_serving_sites_and_redirect_alias_are_internal_referrers(origin):
    assert UsageStore._source_label(origin + "/labs/sql?lab=example&utm_source=youtube") == "internal"


@pytest.mark.parametrize("referrer", [
    "https://datawithpranjal.com.evil.example/path",
    "https://evil-datawithpranjal.com/path",
    "https://datawithwww.pranjal.com/path",
    "https://thedatafoundry.in.evil.example/path",
    "https://evil-thedatafoundry.in/path",
    "https://thedatafoundry.in@evil.example/path",
    "https://datawithpranjal.com@evil.example/path",
    "https://thedatafoundry.in:444/path",
    "https://thedatafoundry.in:bad/path",
    "https://thedatafoundry.in\\@evil.example/path",
    "javascript://thedatafoundry.in/path",
    "https://%74hedatafoundry.in/path",
])
def test_referrer_classification_never_trusts_lookalikes(referrer):
    assert UsageStore._source_label(referrer) != "internal"


def test_referrer_changes_do_not_relabel_external_discovery():
    for referrer, expected in [
        ("", "direct"), ("https://www.youtube.com/watch?v=example", "youtube"),
        ("https://www.google.com/search?q=example", "google"),
        ("https://other.example/path", "other.example"),
    ]:
        assert UsageStore._source_label(referrer) == expected
