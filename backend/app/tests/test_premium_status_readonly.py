"""Status-only, disposable data: no provider or shared database calls."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from app.api.routes import premium as routes
from app.services.auth_service import AuthService, AuthUnauthorizedError
from app.services.premium_access_service import PremiumAccessService
from app.services.premium_status_service import (
    SHARED_STATUS_QUERY,
    get_session_premium_status,
)
from fastapi import FastAPI
from fastapi.testclient import TestClient
from scripts.provision_premium_status import provision

NOW = datetime(2026, 12, 23, 12, tzinfo=UTC)
EMAIL = "status@example.invalid"
ALIASES = ("/api/v1/premium/status", "/v1/premium/status")


def user_row(email=EMAIL, user_id="status-user"):
    return (
        user_id,
        email,
        "Fixture",
        "Student",
        "Beginner",
        None,
        None,
        None,
        None,
        None,
        NOW,
        NOW,
        NOW,
    )


def grant_row(interval="monthly", email=EMAIL):
    return (
        email,
        f"Premium {interval}",
        interval,
        199 if interval == "monthly" else 999,
        "fictional-payment",
        NOW,
        NOW + timedelta(days=30 if interval == "monthly" else 365),
    )


class ReadConnection:
    def __init__(self, row=None, error=None):
        self.row, self.error = row, error
        self.autocommit = False
        self.statements = []
        self.closed = False

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.closed = True

    def cursor(self):
        return self

    def execute(self, query, params):
        assert self.autocommit
        assert query.strip().upper().startswith("SELECT ")
        self.statements.append((query, params))
        if self.error:
            raise self.error

    def fetchone(self):
        return self.row


@pytest.fixture
def flow(monkeypatch):
    auth = AuthService(postgres_url="postgresql://offline/status")
    access = PremiumAccessService(postgres_url="postgresql://offline/status")
    monkeypatch.setattr(auth, "_now", lambda: NOW)
    forbidden = Mock(side_effect=AssertionError("No request setup or old lookup"))
    for obj, name in (
        (auth, "_ensure_postgres_schema"),
        (auth, "get_profile"),
        (access, "_ensure_schema"),
        (access, "get_access"),
    ):
        monkeypatch.setattr(obj, name, forbidden)
    conn = ReadConnection(user_row() + grant_row())
    connect = Mock(return_value=conn)
    monkeypatch.setattr(auth, "_postgres_connect", connect)
    monkeypatch.setattr(access, "_postgres_connect", forbidden)
    monkeypatch.setattr(routes, "auth_service", auth)
    monkeypatch.setattr(routes, "premium_access_service", access)
    app = FastAPI()
    app.include_router(routes.router)
    yield SimpleNamespace(
        auth=auth,
        access=access,
        conn=conn,
        connect=connect,
        forbidden=forbidden,
        client=TestClient(app),
    )
    forbidden.assert_not_called()


@pytest.mark.parametrize("alias", ALIASES)
@pytest.mark.parametrize("interval", [None, "monthly", "yearly"])
def test_alias_payload_and_single_read(flow, alias, interval):
    grant = grant_row(interval) if interval else (None,) * 7
    flow.conn.row = user_row() + grant
    response = flow.client.get(alias, headers={"Authorization": "Bearer exact token "})
    expected = {"email": EMAIL, "unlocked_premium": interval is not None}
    if interval:
        expected.update(
            zip(
                (
                    "plan_label",
                    "billing_interval",
                    "amount_inr",
                    "payment_reference",
                    "granted_at",
                    "expires_at",
                ),
                grant[1:],
            )
        )
        expected.update(
            granted_at=grant[5].isoformat(), expires_at=grant[6].isoformat()
        )
    assert response.status_code == 200 and response.json() == expected
    flow.connect.assert_called_once_with()
    assert flow.conn.closed and len(flow.conn.statements) == 1
    query, params = flow.conn.statements[0]
    assert params == (flow.auth._hash_token("exact token "), NOW)
    assert "s.expires_at >= %s" in query and "s.revoked_at IS NULL" in query
    assert "g.email = u.email AND g.expires_at > NOW()" in query
    assert (
        query.index("FROM playground_users u")
        < query.index("JOIN auth_sessions s")
        < query.index("LEFT JOIN premium_access_grants")
    )


@pytest.mark.parametrize("alias", ALIASES)
@pytest.mark.parametrize("header", [None, "Basic fixture", "Bearer"])
def test_header_rejected_before_database(flow, alias, header):
    response = flow.client.get(
        alias, headers={"Authorization": header} if header else {}
    )
    assert response.status_code == 401
    flow.connect.assert_not_called()


@pytest.mark.parametrize("alias", ALIASES)
def test_invalid_session_is_401_not_inactive_grant(flow, alias):
    flow.conn.row = None
    response = flow.client.get(alias, headers={"Authorization": "Bearer invalid"})
    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid or expired session."}


@pytest.mark.parametrize("alias", ALIASES)
@pytest.mark.parametrize("phase", ["connect", "query"])
def test_shared_failure_closed_without_fallback(flow, alias, phase):
    if phase == "connect":
        flow.connect.side_effect = RuntimeError("isolated outage")
    else:
        flow.conn.error = RuntimeError("isolated missing table or permission")
    response = flow.client.get(alias, headers={"Authorization": "Bearer fixture"})
    assert response.status_code == 503
    assert response.json() == {
        "detail": "Authentication is temporarily unavailable. Please try again shortly."
    }
    flow.connect.assert_called_once()


def test_no_cached_result_across_accounts_grant_or_session_changes(flow):
    for row, unlocked in (
        (user_row() + grant_row(), True),
        (user_row("other@example.invalid", "other") + (None,) * 7, False),
        (user_row() + (None,) * 7, False),
        (user_row() + grant_row("yearly"), True),
    ):
        flow.conn.row = row
        email, grant = get_session_premium_status(flow.auth, flow.access, "fixture")
        assert email == row[1] and (grant is not None) == unlocked
    flow.conn.row = None
    with pytest.raises(AuthUnauthorizedError):
        get_session_premium_status(flow.auth, flow.access, "fixture")
    assert flow.connect.call_count == 5


@pytest.mark.parametrize(
    "email",
    [
        "  STATUS@EXAMPLE.INVALID  ",
        "\tSTATUS@EXAMPLE.INVALID\n",
        "\u2003STATUS@EXAMPLE.INVALID\u2003",
        " status@example.invalid ",
    ],
)
def test_noncanonical_legacy_email_keeps_exact_python_normalization(
    flow, monkeypatch, email
):
    flow.conn.row = user_row(email) + (None,) * 7
    connection = ReadConnection(grant_row())
    monkeypatch.setattr(flow.access, "_postgres_connect", lambda: connection)
    result_email, grant = get_session_premium_status(flow.auth, flow.access, "fixture")
    assert result_email == email.strip() and grant["email"] == EMAIL
    assert connection.statements[0][1] == (EMAIL,)
    assert connection.closed and len(connection.statements) == 1


def test_separate_legacy_postgres_stores_stay_readonly(flow, monkeypatch):
    flow.access.postgres_url = "postgresql://offline/legacy-grants"
    flow.conn.row = user_row()
    connection = ReadConnection(grant_row("yearly"))
    monkeypatch.setattr(flow.access, "_postgres_connect", lambda: connection)
    _, grant = get_session_premium_status(flow.auth, flow.access, "fixture")
    assert grant["billing_interval"] == "yearly"
    assert "LEFT JOIN" not in flow.conn.statements[0][0]
    query = flow.conn.statements[0][0]
    assert query.index("FROM playground_users u") < query.index("JOIN auth_sessions s")
    assert len(connection.statements) == 1 and connection.closed


def test_separate_grant_failure_keeps_500_contract(flow, monkeypatch):
    flow.access.postgres_url = "postgresql://offline/legacy-grants"
    flow.conn.row = user_row()
    monkeypatch.setattr(
        flow.access,
        "_postgres_connect",
        lambda: ReadConnection(error=RuntimeError("fixture failure")),
    )
    response = flow.client.get(ALIASES[0], headers={"Authorization": "Bearer fixture"})
    assert response.status_code == 500
    assert response.json()["detail"].startswith(
        "Premium access is temporarily unavailable."
    )


@pytest.mark.parametrize(
    "state", ["invalid", "expired", "revoked", "active", "expired-grant", "absent"]
)
def test_memory_path_preserved(monkeypatch, state):
    auth, access = AuthService(postgres_url=""), PremiumAccessService(postgres_url="")
    monkeypatch.setattr(auth, "_now", lambda: NOW)
    monkeypatch.setattr(
        auth,
        "_memory_users",
        {
            EMAIL: dict(
                zip(
                    (
                        "id",
                        "email",
                        "full_name",
                        "role",
                        "experience_level",
                        "target_role",
                        "country",
                        "phone",
                        "linkedin_url",
                        "preparation_goal",
                        "created_at",
                        "updated_at",
                        "last_login_at",
                    ),
                    user_row(),
                )
            )
        },
    )
    monkeypatch.setattr(
        auth,
        "_memory_sessions",
        {
            auth._hash_token("fixture"): {
                "user_id": "status-user",
                "revoked_at": NOW if state == "revoked" else None,
                "expires_at": NOW - timedelta(seconds=1) if state == "expired" else NOW,
            }
        }
        if state != "invalid"
        else {},
    )
    grant = dict(
        zip(
            (
                "email",
                "plan_label",
                "billing_interval",
                "amount_inr",
                "payment_reference",
                "granted_at",
                "expires_at",
            ),
            grant_row(),
        )
    )
    grant["expires_at"] = datetime.now(UTC) + timedelta(
        days=-1 if state == "expired-grant" else 1
    )
    monkeypatch.setattr(
        access, "_memory_grants", {EMAIL: grant} if state != "absent" else {}
    )
    if state in ("invalid", "expired", "revoked"):
        with pytest.raises(AuthUnauthorizedError):
            get_session_premium_status(auth, access, "fixture")
    else:
        assert (get_session_premium_status(auth, access, "fixture")[1] is not None) == (
            state == "active"
        )


def test_provisioning_requires_explicit_separate_call(flow, monkeypatch):
    connection = ReadConnection()
    auth_setup, grant_setup = Mock(), Mock()
    monkeypatch.setattr(flow.auth, "_postgres_connect", lambda: connection)
    monkeypatch.setattr(flow.auth, "_ensure_postgres_schema", auth_setup)
    monkeypatch.setattr(flow.access, "_ensure_schema", grant_setup)
    provision(flow.auth, flow.access)
    auth_setup.assert_called_once_with(connection)
    grant_setup.assert_called_once_with(connection)
    flow.access.postgres_url = None
    with pytest.raises(ValueError):
        provision(flow.auth, flow.access)


def test_real_isolated_postgres_status(tmp_path, monkeypatch, record_property):
    pgserver = pytest.importorskip("pgserver")
    import psycopg

    pg = pgserver.get_server(tmp_path / "pg")
    try:
        uri = pg.get_uri()
        auth, access = (
            AuthService(postgres_url=uri),
            PremiumAccessService(postgres_url=uri),
        )
        # Explicit fixture provisioning, never a request or startup side effect.
        provision(auth, access)
        monkeypatch.setattr(auth, "_now", lambda: NOW)
        with psycopg.connect(uri) as c:
            c.execute(
                "INSERT INTO playground_users(id,email,full_name,role,experience_level) VALUES('status-user',%s,'Fixture','Student','Beginner')",
                (EMAIL,),
            )
            c.execute(
                "INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES(%s,'status-user',%s)",
                (auth._hash_token("fixture"), NOW),
            )
        calls = []

        def readonly():
            connection = psycopg.connect(
                uri, options="-c default_transaction_read_only=on"
            )
            calls.append(connection)
            return connection

        monkeypatch.setattr(auth, "_postgres_connect", readonly)
        monkeypatch.setattr(
            auth,
            "_ensure_postgres_schema",
            Mock(side_effect=AssertionError("request DDL")),
        )
        monkeypatch.setattr(
            access, "_ensure_schema", Mock(side_effect=AssertionError("request DDL"))
        )
        assert get_session_premium_status(auth, access, "fixture") == (EMAIL, None)
        with pytest.raises(AuthUnauthorizedError):
            get_session_premium_status(auth, access, "unknown")
        with pytest.raises(AuthUnauthorizedError):
            get_session_premium_status(auth, access, "fixture ")
        for interval in ("monthly", "yearly"):
            with psycopg.connect(uri) as c:
                c.execute(
                    "INSERT INTO premium_access_grants(email,plan_label,billing_interval,amount_inr,payment_reference,granted_at,expires_at) VALUES(%s,%s,%s,%s,%s,NOW(),NOW()+INTERVAL '1 day') ON CONFLICT(email) DO UPDATE SET billing_interval=EXCLUDED.billing_interval,expires_at=EXCLUDED.expires_at",
                    grant_row(interval)[:5],
                )
            assert (
                get_session_premium_status(auth, access, "fixture")[1][
                    "billing_interval"
                ]
                == interval
            )
        with psycopg.connect(uri) as c:
            c.execute(
                "INSERT INTO playground_users(id,email,full_name,role,experience_level) VALUES('other','other@example.invalid','Other','Student','Beginner')"
            )
            c.execute(
                "INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES(%s,'other',%s)",
                (auth._hash_token("other"), NOW),
            )
        assert get_session_premium_status(auth, access, "other") == (
            "other@example.invalid",
            None,
        )
        # A later grant must be visible immediately, with no login/cache refresh.
        with psycopg.connect(uri) as c:
            c.execute(
                "INSERT INTO premium_access_grants(email,plan_label,billing_interval,amount_inr,payment_reference,granted_at,expires_at) VALUES('other@example.invalid','Fresh','yearly',999,'fresh',NOW(),NOW()+INTERVAL '1 day')"
            )
        assert (
            get_session_premium_status(auth, access, "other")[1]["plan_label"]
            == "Fresh"
        )
        with psycopg.connect(uri) as c:
            c.execute(
                "DELETE FROM premium_access_grants WHERE email='other@example.invalid'"
            )
        assert get_session_premium_status(auth, access, "other") == (
            "other@example.invalid",
            None,
        )
        with psycopg.connect(uri) as c:
            c.execute(
                "UPDATE premium_access_grants SET expires_at=NOW()-INTERVAL '1 second'"
            )
        assert get_session_premium_status(auth, access, "fixture") == (EMAIL, None)
        # Fresh grant and revoked/expired sessions must not reuse an earlier result.
        with psycopg.connect(uri) as c:
            c.execute(
                "UPDATE premium_access_grants SET expires_at=NOW()+INTERVAL '1 day'"
            )
            c.execute("UPDATE auth_sessions SET revoked_at=NOW()")
        with pytest.raises(AuthUnauthorizedError):
            get_session_premium_status(auth, access, "fixture")
        with psycopg.connect(uri) as c:
            c.execute(
                "UPDATE auth_sessions SET revoked_at=NULL,expires_at=%s",
                (NOW - timedelta(microseconds=1),),
            )
        with pytest.raises(AuthUnauthorizedError):
            get_session_premium_status(auth, access, "fixture")
        assert all(c.closed for c in calls)
        # Existing primary keys support all three equality joins; no new index.
        with psycopg.connect(uri) as c:
            rows = c.execute(
                "SELECT tablename,indexdef FROM pg_indexes WHERE tablename IN ('auth_sessions','playground_users','premium_access_grants')"
            ).fetchall()
            assert all(
                any(
                    t == table and "UNIQUE INDEX" in d and f"({column})" in d
                    for t, d in rows
                )
                for table, column in [
                    ("auth_sessions", "token_hash"),
                    ("playground_users", "id"),
                    ("premium_access_grants", "email"),
                ]
            )
            c.execute(
                "INSERT INTO playground_users(id,email,full_name,role,experience_level) SELECT 'bulk-'||n,'bulk-'||n||'@example.invalid','Fixture','Student','Beginner' FROM generate_series(1,1000) n"
            )
            c.execute(
                "INSERT INTO auth_sessions(token_hash,user_id,expires_at) SELECT 'unused-'||n,'bulk-'||n,NOW()+INTERVAL '1 day' FROM generate_series(1,1000) n"
            )
            c.execute(
                "INSERT INTO premium_access_grants SELECT 'bulk-'||n||'@example.invalid','Fixture','monthly',199,'unused-'||n,NOW(),NOW()+INTERVAL '1 day' FROM generate_series(1,1000) n"
            )
            for table in ("playground_users", "auth_sessions", "premium_access_grants"):
                c.execute(f"ANALYZE {table}")
            plan = c.execute(
                "EXPLAIN (FORMAT JSON) " + SHARED_STATUS_QUERY,
                (auth._hash_token("fixture"), NOW),
            ).fetchone()[0][0]["Plan"]

            def index_names(node):
                return ({node["Index Name"]} if "Index Name" in node else set()).union(
                    *(index_names(child) for child in node.get("Plans", []))
                )

            assert {
                "playground_users_pkey",
                "auth_sessions_pkey",
                "premium_access_grants_pkey",
            } <= index_names(plan)
            record_property("shared_query_plan", json.dumps(plan))
    finally:
        pg.cleanup()


@pytest.mark.parametrize("shared", [True, False])
def test_real_postgres_lookup_waits_in_existing_setup_relation_order(
    tmp_path, monkeypatch, shared
):
    """A waiting status read must not hold auth_sessions ahead of user setup."""
    pgserver = pytest.importorskip("pgserver")
    import psycopg

    pg = pgserver.get_server(tmp_path / "order-pg")
    try:
        uri = pg.get_uri()
        auth, access = (
            AuthService(postgres_url=uri),
            PremiumAccessService(postgres_url=uri),
        )
        provision(auth, access)
        if not shared:
            access.postgres_url = "postgresql://offline/separate-grants"
        started = Event()
        pids = []

        def connect():
            c = psycopg.connect(uri, options="-c default_transaction_read_only=on")
            pids.append(c.info.backend_pid)
            started.set()
            return c

        monkeypatch.setattr(auth, "_postgres_connect", connect)

        def missing_session():
            with pytest.raises(AuthUnauthorizedError):
                get_session_premium_status(auth, access, "missing-key")
            return "rejected"

        with ThreadPoolExecutor(max_workers=1) as pool:
            with psycopg.connect(uri) as setup:
                setup.execute("LOCK TABLE playground_users IN ACCESS EXCLUSIVE MODE")
                future = pool.submit(missing_session)
                assert started.wait(3)
                for _ in range(200):
                    row = setup.execute(
                        "SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s",
                        (pids[0],),
                    ).fetchone()
                    if row and row[0] == "Lock":
                        break
                    time.sleep(0.01)
                else:
                    pytest.fail(
                        "Status did not reach the controlled relation-lock wait"
                    )
                # This deadlocks/times out if SELECT acquired auth_sessions first.
                setup.execute("SET LOCAL lock_timeout='1s'")
                setup.execute("LOCK TABLE auth_sessions IN ACCESS EXCLUSIVE MODE")
                setup.commit()
            assert future.result(timeout=3) == "rejected"
    finally:
        pg.cleanup()
