"""Explicit operator-only setup for fresh installs; never imported by the app."""

import argparse

from app.services.auth_service import AuthService
from app.services.premium_access_service import PremiumAccessService


def provision(auth: AuthService, access: PremiumAccessService) -> None:
    if not auth.postgres_url or auth.postgres_url != access.postgres_url:
        raise ValueError("A single configured Postgres database is required.")
    with auth._postgres_connect() as connection, connection.cursor() as cursor:
        auth._ensure_postgres_schema(cursor)
        access._ensure_schema(cursor)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", required=True)
    parser.parse_args()
    provision(AuthService(), PremiumAccessService())
    print("Status storage setup completed.")
