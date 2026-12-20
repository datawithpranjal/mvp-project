from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api.routes import auth as auth_route
from app.core.config import (
    Settings, TDF_IN_API_HOST, TDF_IN_GOOGLE_CALLBACK_URI,
    TDF_LEGACY_GOOGLE_CALLBACK_URI,
)
from app.services import auth_service as auth_module
from app.services.auth_service import AuthService, AuthValidationError


OLD_API = "https://api.datawithpranjal.com"
NEW_API = "https://api.thedatafoundry.in"
OLD_FRONT = "https://datawithpranjal.com"
NEW_FRONT = "https://thedatafoundry.in"
RETURN_TO = "/labs/sql?lab=synthetic&plan=monthly#local-draft"


@pytest.fixture
def setup(monkeypatch):
    for name, value in [
        ("_memory_users", {}), ("_memory_sessions", {}),
        ("_memory_otps", []), ("_memory_otp_verify_failures", []),
    ]:
        monkeypatch.setattr(AuthService, name, value)

    def make(**changes):
        values = dict(
            _env_file=None, postgres_url="", environment="production",
            tdf_enable_in_api_callback=True, tdf_enable_in_origin=True,
            frontend_base_url=OLD_FRONT,
            google_oauth_frontend_origins=["https://www.datawithpranjal.com"],
            google_oauth_client_id="synthetic-local-client",
            google_oauth_client_secret="synthetic-local-fixture-only",
            google_oauth_state_secret="synthetic-local-state-only",
            google_oauth_redirect_uri=TDF_LEGACY_GOOGLE_CALLBACK_URI,
        )
        values.update(changes)
        settings = Settings(**values)
        monkeypatch.setattr(auth_module, "get_settings", lambda: settings)
        instance = AuthService(postgres_url="")
        monkeypatch.setattr(instance, "_capture_signup_email", lambda *args: None)
        monkeypatch.setattr(instance, "_record_login_usage", lambda *args: None)
        monkeypatch.setattr(instance, "_deliver_otp", lambda *args: None)
        return instance

    return make


@pytest.fixture
def provider(monkeypatch):
    lock = Lock()
    expected, exchanges = {}, []

    def issue(callback_uri):
        with lock:
            code = "synthetic-code-" + str(len(expected))
            expected[code] = callback_uri
            return code

    def post(url, *, data, **kwargs):
        assert url == "https://oauth2.googleapis.com/token"
        with lock:
            matches = data["redirect_uri"] == expected[data["code"]]
            exchanges.append(data["redirect_uri"])
        return httpx.Response(200 if matches else 400, request=httpx.Request("POST", url),
            json={"access_token": "synthetic-provider-token"} if matches else {"error": "redirect_uri_mismatch"})

    def get(url, **kwargs):
        assert url == "https://openidconnect.googleapis.com/v1/userinfo"
        return httpx.Response(200, request=httpx.Request("GET", url), json={
            "email": "synthetic.callback.fixture@gmail.com",
            "email_verified": True, "name": "Synthetic Fixture",
        })

    monkeypatch.setattr(auth_module.httpx, "post", post)
    monkeypatch.setattr(auth_module.httpx, "get", get)
    return issue, exchanges


def client(monkeypatch, instance, api):
    monkeypatch.setattr(auth_route, "auth_service", instance)
    app = FastAPI()
    app.include_router(auth_route.router)
    return TestClient(app, base_url=api)


def start(c, origin):
    info = c.get("/api/v1/auth/google/start-url", params={
        "frontend_origin": origin, "return_to": RETURN_TO,
    })
    assert info.status_code == 200
    query = parse_qs(urlsplit(info.json()["url"]).query)
    response = c.get("/api/v1/auth/google/start", params={
        "state": query["state"][0],
    }, follow_redirects=False)
    assert response.status_code == 307
    assert parse_qs(urlsplit(response.headers["location"]).query)["redirect_uri"] == query["redirect_uri"]
    cookie = response.headers["set-cookie"].lower()
    assert "domain=" not in cookie
    assert all(flag in cookie for flag in ["secure", "httponly", "samesite=lax", "max-age=900", "path=/"])
    return query["state"][0], query["redirect_uri"][0]


@pytest.mark.parametrize("changes", [
    {"tdf_enable_in_api_callback": False},
    {"environment": "development"}, {"environment": "preview"},
    {"environment": "production "},
    {"google_oauth_redirect_uri": "https://configured.example/callback"},
    {"google_oauth_redirect_uri": "https://api.datawithpranjal.com/v1/auth/google/callback"},
    {"google_oauth_redirect_uri": "http://api.datawithpranjal.com/api/v1/auth/google/callback"},
    {"google_oauth_redirect_uri": None},
])
def test_secure_config_gate_preserves_existing_callback(setup, changes):
    instance = setup(**changes)
    assert instance.google_callback_uri_for_host(TDF_IN_API_HOST) is None
    assert instance._google_callback_uri(None) == instance.google_redirect_uri
    with pytest.raises(AuthValidationError):
        instance._google_callback_uri(TDF_IN_GOOGLE_CALLBACK_URI)


def test_default_off_and_boolean_setting_only():
    assert Settings(_env_file=None).tdf_enable_in_api_callback is False
    with pytest.raises(ValidationError):
        Settings(_env_file=None, tdf_enable_in_api_callback="https://arbitrary.example")


def test_public_boolean_environment_opt_in(monkeypatch):
    monkeypatch.setenv("TDF_ENABLE_IN_API_CALLBACK", "true")
    assert Settings(_env_file=None).tdf_enable_in_api_callback is True


@pytest.mark.parametrize("host", [
    None, "", "api.datawithpranjal.com", "api.thedatafoundry.in:443",
    "api.thedatafoundry.in:444", "API.THEDATAFOUNDRY.IN",
    "api.thedatafoundry.in.", "api.thedatafoundry.in.evil.example",
    "evil-api.thedatafoundry.in", "www.thedatafoundry.in",
    "api.thedatafoundry.in@evil.example", "https://api.thedatafoundry.in",
    " api.thedatafoundry.in", "api.thedatafoundry.in\n",
])
def test_host_is_exact_selector_never_a_url_source(setup, host):
    instance = setup()
    assert instance.google_callback_uri_for_host(host) is None
    assert instance.google_redirect_uri == TDF_LEGACY_GOOGLE_CALLBACK_URI


@pytest.mark.parametrize("callback", [
    "https://evil.example/callback", TDF_IN_GOOGLE_CALLBACK_URI + "?next=bad",
    "http://api.thedatafoundry.in/api/v1/auth/google/callback",
])
def test_internal_override_refuses_other_values(setup, callback):
    with pytest.raises(AuthValidationError):
        setup().google_login_url(callback_uri=callback)


def test_forwarded_and_query_input_do_not_select_callback(setup, monkeypatch):
    instance = setup()
    c = client(monkeypatch, instance, OLD_API)
    response = c.get("/api/v1/auth/google/start-url", params={
        "redirect_uri": "https://evil.example", "callback_uri": TDF_IN_GOOGLE_CALLBACK_URI,
    }, headers={"X-Forwarded-Host": TDF_IN_API_HOST, "Forwarded": "host=" + TDF_IN_API_HOST})
    assert parse_qs(urlsplit(response.json()["url"]).query)["redirect_uri"] == [TDF_LEGACY_GOOGLE_CALLBACK_URI]
    c = client(monkeypatch, instance, NEW_API)
    response = c.get("/api/v1/auth/google/start-url", headers={"X-Forwarded-Host": "evil.example"})
    assert parse_qs(urlsplit(response.json()["url"]).query)["redirect_uri"] == [TDF_IN_GOOGLE_CALLBACK_URI]
    assert instance.google_redirect_uri == TDF_LEGACY_GOOGLE_CALLBACK_URI


def test_old_inflight_callback_and_existing_session_survive_opt_in(setup, provider, monkeypatch):
    issue, exchanges = provider
    old = setup(tdf_enable_in_api_callback=False)
    c = client(monkeypatch, old, OLD_API)
    first_state, first_uri = start(c, OLD_FRONT)
    first = c.get("/api/v1/auth/google/callback", params={
        "state": first_state, "code": issue(first_uri),
    }, follow_redirects=False)
    existing_token = parse_qs(urlsplit(first.headers["location"]).fragment)["token"][0]
    existing_id = old.get_profile(existing_token).id
    # A second login is already in flight when the new opt-in becomes active.
    state, uri = start(c, OLD_FRONT)
    code = issue(uri)
    enabled = setup()
    monkeypatch.setattr(auth_route, "auth_service", enabled)
    result = c.get("/api/v1/auth/google/callback", params={"state": state, "code": code}, follow_redirects=False)
    location = urlsplit(result.headers["location"])
    fragment = parse_qs(location.fragment)
    assert location.scheme + "://" + location.netloc == OLD_FRONT
    assert fragment["return_to"] == [RETURN_TO]
    token = fragment["token"][0]
    profile = enabled.get_profile(token)
    assert profile.id == existing_id
    for api in [OLD_API, NEW_API]:
        other = client(monkeypatch, enabled, api)
        for retained_token in [existing_token, token]:
            response = other.get("/api/v1/auth/me", headers={"Authorization": "Bearer " + retained_token})
            assert response.status_code == 200 and response.json()["id"] == existing_id
    assert exchanges == [TDF_LEGACY_GOOGLE_CALLBACK_URI] * 2
    assert enabled.google_redirect_uri == TDF_LEGACY_GOOGLE_CALLBACK_URI


@pytest.mark.parametrize("configured", [
    "https://configured.example/callback",
    "https://api.datawithpranjal.com/v1/auth/google/callback",
    "http://localhost:8000/api/v1/auth/google/callback",
])
def test_other_configured_callbacks_keep_authorize_and_exchange(setup, provider, configured):
    issue, exchanges = provider
    instance = setup(google_oauth_redirect_uri=configured)
    assert instance.google_callback_uri_for_host(TDF_IN_API_HOST) is None
    url = instance.google_login_url()
    assert parse_qs(urlsplit(url).query)["redirect_uri"] == [configured]
    instance._fetch_google_user_info(issue(configured))
    assert exchanges == [configured]


@pytest.mark.parametrize("field", ["google_oauth_client_id", "google_oauth_client_secret"])
def test_opt_in_never_bypasses_existing_credential_gate(setup, monkeypatch, field):
    instance = setup(**{field: None})
    c = client(monkeypatch, instance, NEW_API)
    assert c.get("/api/v1/auth/providers").json()["google"] is False
    assert c.get("/api/v1/auth/google/start-url").status_code == 400


@pytest.mark.parametrize("api,expected", [(OLD_API, TDF_LEGACY_GOOGLE_CALLBACK_URI), (NEW_API, TDF_IN_GOOGLE_CALLBACK_URI)])
@pytest.mark.parametrize("origin", [OLD_FRONT, "https://www.datawithpranjal.com", NEW_FRONT])
def test_actual_start_and_callback_keep_cookie_uri_origin_and_state(setup, provider, monkeypatch, api, expected, origin):
    issue, exchanges = provider
    instance = setup()
    c = client(monkeypatch, instance, api)
    state, uri = start(c, origin)
    assert uri == expected
    assert set(instance._parse_google_state(state)) == {"return_to", "frontend_origin", "created_at", "nonce"}
    response = c.get("/api/v1/auth/google/callback", params={"state": state, "code": issue(uri)}, follow_redirects=False)
    location = urlsplit(response.headers["location"])
    assert location.scheme + "://" + location.netloc == origin
    assert parse_qs(location.fragment)["return_to"] == [RETURN_TO]
    assert exchanges == [expected]
    assert response.headers["cache-control"] == "no-store" and response.headers["referrer-policy"] == "no-referrer"
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert instance.google_redirect_uri == TDF_LEGACY_GOOGLE_CALLBACK_URI


@pytest.mark.parametrize("api", [OLD_API, NEW_API])
def test_cancel_and_missing_cookie_preserve_boundaries(setup, provider, monkeypatch, api):
    issue, exchanges = provider
    instance = setup()
    c = client(monkeypatch, instance, api)
    state, uri = start(c, NEW_FRONT)
    c.cookies.clear()
    denied = c.get("/api/v1/auth/google/callback", params={"state": state, "code": issue(uri)}, follow_redirects=False)
    assert "error=" in denied.headers["location"] and not urlsplit(denied.headers["location"]).fragment
    state, _ = start(c, NEW_FRONT)
    cancelled = c.get("/api/v1/auth/google/callback", params={"state": state, "error": "access_denied"}, follow_redirects=False)
    assert cancelled.headers["location"].startswith(NEW_FRONT + "/auth/callback?error=")
    assert exchanges == []


def test_mixed_concurrency_uses_request_local_uris(setup, provider):
    issue, exchanges = provider
    instance = setup()
    def run(index):
        host = "api.datawithpranjal.com" if index % 2 else TDF_IN_API_HOST
        expected = TDF_LEGACY_GOOGLE_CALLBACK_URI if index % 2 else TDF_IN_GOOGLE_CALLBACK_URI
        override = instance.google_callback_uri_for_host(host)
        kwargs = {"callback_uri": override} if override is not None else {}
        url = instance.google_login_url(frontend_origin=NEW_FRONT, **kwargs)
        assert parse_qs(urlsplit(url).query)["redirect_uri"] == [expected]
        assert instance._fetch_google_user_info(issue(expected), **kwargs)["email_verified"]
        assert instance.google_redirect_uri == TDF_LEGACY_GOOGLE_CALLBACK_URI
        return expected
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(run, range(64)))
    assert results.count(TDF_IN_GOOGLE_CALLBACK_URI) == 32
    assert results.count(TDF_LEGACY_GOOGLE_CALLBACK_URI) == 32
    assert len(exchanges) == 64
    assert instance.google_redirect_uri == TDF_LEGACY_GOOGLE_CALLBACK_URI


def test_disabling_after_new_start_requires_operational_continuity(setup, provider, monkeypatch):
    issue, exchanges = provider
    enabled = setup()
    c = client(monkeypatch, enabled, NEW_API)
    state, uri = start(c, NEW_FRONT)
    assert uri == TDF_IN_GOOGLE_CALLBACK_URI
    code = issue(uri)
    disabled = setup(tdf_enable_in_api_callback=False)
    monkeypatch.setattr(auth_route, "auth_service", disabled)
    result = c.get("/api/v1/auth/google/callback", params={"code": code, "state": state}, follow_redirects=False)
    # This expected negative documents why live rollback must retain the
    # compatibility handler/flag for new-host clients instead of flipping off.
    location = urlsplit(result.headers["location"])
    assert location.scheme + "://" + location.netloc == NEW_FRONT
    assert "error=" in location.query and not location.fragment
    assert exchanges == [TDF_LEGACY_GOOGLE_CALLBACK_URI]
