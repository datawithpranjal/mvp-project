"""Read-only status lookup. Provisioning belongs outside the request path."""

from typing import Any

from app.services.auth_service import (
    AuthService,
    AuthServiceError,
    AuthUnauthorizedError,
)
from app.services.premium_access_service import (
    PremiumAccessService,
    PremiumAccessServiceError,
)

USER_COLUMNS = """u.id, u.email, u.full_name, u.role, u.experience_level,
    u.target_role, u.country, u.phone, u.linkedin_url, u.preparation_goal,
    u.created_at, u.updated_at, u.last_login_at"""
GRANT_FIELDS = (
    "email",
    "plan_label",
    "billing_interval",
    "amount_inr",
    "payment_reference",
    "granted_at",
    "expires_at",
)
SESSION_FILTER = "s.token_hash = %s AND s.revoked_at IS NULL AND s.expires_at >= %s"
SHARED_STATUS_QUERY = f"""
    SELECT {USER_COLUMNS},
           g.email, g.plan_label, g.billing_interval, g.amount_inr,
           g.payment_reference, g.granted_at, g.expires_at
    FROM playground_users u
    JOIN auth_sessions s ON s.user_id = u.id
    LEFT JOIN premium_access_grants g ON g.email = u.email AND g.expires_at > NOW()
    WHERE {SESSION_FILTER}
"""


def _read_session(auth: AuthService, token: str, *, include_grant: bool) -> Any:
    try:
        with auth._postgres_connect() as connection:
            # One SELECT round trip; no implicit BEGIN/COMMIT or setup statements.
            connection.autocommit = True
            with connection.cursor() as cursor:
                query = (
                    SHARED_STATUS_QUERY
                    if include_grant
                    else f"""
                    SELECT {USER_COLUMNS}
                    FROM playground_users u JOIN auth_sessions s ON s.user_id = u.id
                    WHERE {SESSION_FILTER}
                """
                )
                cursor.execute(query, (auth._hash_token(token), auth._now()))
                return cursor.fetchone()
    except Exception as exc:
        # A combined lookup cannot establish a valid session if the read fails.
        # Preserve the route's existing unavailable-auth response; never fall back
        # to a remembered entitlement or retry against another source.
        raise AuthServiceError(f"Unable to read session. {exc}") from exc


def _read_grant(access: PremiumAccessService, email: str) -> dict[str, Any] | None:
    if not access.postgres_url:
        return access.get_access(email)
    try:
        with access._postgres_connect() as connection:
            connection.autocommit = True
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT email, plan_label, billing_interval, amount_inr, "
                    "payment_reference, granted_at, expires_at "
                    "FROM premium_access_grants WHERE email = %s AND expires_at > NOW() LIMIT 1",
                    (email.strip().lower(),),
                )
                row = cursor.fetchone()
        return dict(zip(GRANT_FIELDS, row)) if row else None
    except Exception as exc:
        raise PremiumAccessServiceError(
            f"Unable to check premium access. {exc}"
        ) from exc


def get_session_premium_status(
    auth: AuthService,
    access: PremiumAccessService,
    token: str,
) -> tuple[str, dict[str, Any] | None]:
    shared = bool(auth.postgres_url and auth.postgres_url == access.postgres_url)
    if auth.postgres_url:
        row = _read_session(auth, token, include_grant=shared)
        if row is None:
            raise AuthUnauthorizedError("Invalid or expired session.")
        profile = auth._profile_from_row(auth._row_to_user(row[:13]))
        # Auth writes canonical emails. Exact indexed equality covers that path.
        # Legacy noncanonical rows still use Python's original strip/lower rules,
        # including Unicode whitespace/case, via a separate read-only lookup.
        if shared and row[1] == profile.email.strip().lower():
            grant = dict(zip(GRANT_FIELDS, row[13:])) if row[13] is not None else None
            return profile.email, grant
    else:
        profile = auth.get_profile(token)
    return profile.email, _read_grant(access, profile.email)
