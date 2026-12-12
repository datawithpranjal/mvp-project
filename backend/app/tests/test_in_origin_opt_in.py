from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

from app.api.routes import auth as auth_route
from app.core import config
from app.services import auth_service as auth_module


OLD = ["https://datawithpranjal.com", "https://www.datawithpranjal.com"]
NEW = "https://thedatafoundry.in"
REDIRECT_ONLY = "https://www.thedatafoundry.in"


def settings_for(enabled=False, **overrides):
    return config.Settings(
        _env_file=None,
        **{
            "tdf_enable_in_origin": enabled,
            "frontend_base_url": OLD[0],
            "backend_cors_origins": list(OLD),
            "backend_cors_origin_regex": r"^https://previously-approved\.example$",
            "google_oauth_frontend_origins": [OLD[1]],
            "google_oauth_client_id": "owned-test-client",
            "google_oauth_client_secret": "owned-test-secret",
            "google_oauth_state_secret": "owned-test-state",
            "google_oauth_redirect_uri": "https://api.legacy.example/api/v1/auth/google/callback",
            **overrides,
        },
    )


def local_runtime(monkeypatch, settings):
    # Execute the actual main module with owned Settings. No global app reload,
    # deployed service, database/identity write or provider navigation.
    monkeypatch.setattr(config, "get_settings", lambda: settings)
    monkeypatch.setattr(auth_module, "get_settings", lambda: settings)
    service = auth_module.AuthService()
    service.postgres_url = None
    monkeypatch.setattr(auth_route, "auth_service", service)
    spec = spec_from_file_location("app._owned_in_origin_main", Path(config.__file__).parents[1] / "main.py")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, service, TestClient(module.app, base_url="https://api.legacy.example")


def test_flag_defaults_off_without_changing_original_settings(monkeypatch):
    monkeypatch.delenv("TDF_ENABLE_IN_ORIGIN", raising=False)
    settings = config.Settings(_env_file=None, frontend_base_url=OLD[0],
                               backend_cors_origins=OLD, google_oauth_frontend_origins=[OLD[1]])
    assert settings.tdf_enable_in_origin is False
    assert settings.effective_backend_cors_origins == OLD
    assert settings.effective_google_oauth_frontend_origins == [OLD[1]]


@pytest.mark.parametrize("enabled", [False, True])
def test_existing_lists_regex_and_returned_copies_are_preserved(enabled):
    cors = [*OLD, "https://previously-approved.example"]
    google = [OLD[1], "https://previously-approved.example"]
    settings = settings_for(enabled, backend_cors_origins=cors, google_oauth_frontend_origins=google)
    extra = [NEW] if enabled else []
    assert settings.effective_backend_cors_origins == cors + extra
    assert settings.effective_google_oauth_frontend_origins == google + extra
    assert settings.backend_cors_origin_regex == r"^https://previously-approved\.example$"
    assert settings.frontend_base_url == OLD[0]
    settings.effective_backend_cors_origins.append("https://not-retained.example")
    settings.effective_google_oauth_frontend_origins.clear()
    assert settings.backend_cors_origins == cors
    assert settings.google_oauth_frontend_origins == google
    assert cors == [*OLD, "https://previously-approved.example"]
    assert google == [OLD[1], "https://previously-approved.example"]
    assert settings.effective_backend_cors_origins == cors + extra
    assert settings.effective_google_oauth_frontend_origins == google + extra


@pytest.mark.parametrize("enabled", [False, True])
def test_already_present_exact_origin_is_preserved_not_duplicated(enabled):
    settings = settings_for(enabled, backend_cors_origins=[*OLD, NEW], google_oauth_frontend_origins=[OLD[1], NEW])
    assert settings.effective_backend_cors_origins == [*OLD, NEW]
    assert settings.effective_google_oauth_frontend_origins == [OLD[1], NEW]


def test_environment_accepts_boolean_not_an_origin(monkeypatch):
    monkeypatch.setenv("TDF_ENABLE_IN_ORIGIN", "true")
    monkeypatch.setenv("TDF_IN_ORIGIN", "https://evil.example")
    enabled = config.Settings(_env_file=None)
    assert enabled.tdf_enable_in_origin is True
    assert enabled.effective_backend_cors_origins[-1] == NEW
    assert enabled.effective_google_oauth_frontend_origins[-1] == NEW
    monkeypatch.setenv("TDF_ENABLE_IN_ORIGIN", "false")
    assert config.Settings(_env_file=None).tdf_enable_in_origin is False
    monkeypatch.setenv("TDF_ENABLE_IN_ORIGIN", "https://evil.example")
    with pytest.raises(ValidationError):
        config.Settings(_env_file=None)


@pytest.mark.parametrize("enabled", [False, True])
def test_existing_cors_regex_still_works_but_never_grants_google_return(monkeypatch, enabled):
    _, _, client = local_runtime(monkeypatch, settings_for(enabled))
    origin = "https://previously-approved.example"
    response = client.options("/api/v1/auth/me", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert client.get("/api/v1/auth/google/start-url", params={"frontend_origin": origin}).status_code == 400


@pytest.mark.parametrize("enabled", [False, True])
@pytest.mark.parametrize("origin", [*OLD, NEW, REDIRECT_ONLY, "https://thedatafoundry.in.evil.example"])
def test_actual_app_cors_and_google_use_the_same_opt_in(monkeypatch, enabled, origin):
    settings = settings_for(enabled)
    module, service, client = local_runtime(monkeypatch, settings)
    expected = origin in OLD or (enabled and origin == NEW)
    middleware = next(item for item in module.app.user_middleware if item.cls is CORSMiddleware)
    assert middleware.kwargs["allow_origins"] == OLD + ([NEW] if enabled else [])
    assert middleware.kwargs["allow_origin_regex"] == settings.backend_cors_origin_regex
    assert service.google_frontend_origins == {OLD[1], *([NEW] if enabled else [])}
    preflight = client.options("/api/v1/auth/me", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})
    assert preflight.status_code == (200 if expected else 400)
    assert preflight.headers.get("access-control-allow-origin") == (origin if expected else None)
    # Origin approval never substitutes for server authentication.
    assert client.get("/api/v1/auth/me", headers={"Origin": origin}).status_code == 401
    destination = "/labs/sql?lab=owned&utm_source=qa#editor"
    result = client.get("/api/v1/auth/google/start-url", params={"frontend_origin": origin, "return_to": destination})
    assert result.status_code == (200 if expected else 400)
    if not expected:
        assert "location" not in result.headers
        return
    state = parse_qs(urlparse(result.json()["url"]).query)["state"][0]
    assert service._parse_google_state(state)["return_to"] == destination
    client.get("/api/v1/auth/google/start", params={"state": state}, follow_redirects=False)
    callback = client.get("/api/v1/auth/google/callback", params={"state": state, "error": "access_denied"}, follow_redirects=False)
    target = urlparse(callback.headers["location"])
    assert f"{target.scheme}://{target.netloc}" == origin
    assert target.path == "/auth/callback"
    assert "token" not in parse_qs(target.fragment)
    assert callback.headers["cache-control"] == "no-store"
    assert callback.headers["referrer-policy"] == "no-referrer"
    assert "Max-Age=0" in callback.headers["set-cookie"]
