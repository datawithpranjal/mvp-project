# Premium status storage

Both status GET aliases perform reads only. With the same configured PostgreSQL
database they use one connection and one parameterized SELECT, joining the existing
session token primary key, user primary key and grant email primary key. Connections
use autocommit to avoid an extra transaction round trip. Nothing is cached. Revoked
sessions are rejected; session expiry remains inclusive and grant expiry strict.
Both shared and session-only SQL name playground_users before auth_sessions,
followed by the optional grant, matching existing auth setup relation acquisition.

Memory-backed tests keep their existing behavior. Separately configured legacy
stores use read-only session/grant lookups. Noncanonical legacy user emails retain
Python's existing strip/lower normalization through a second read-only grant lookup.
A combined database failure returns the existing unavailable-auth 503 response;
a separate grant-read failure retains the existing Premium-unavailable 500 response.
Neither failure returns an entitlement. Other auth/payment paths are unchanged.

Existing installations need no new table, column, index, policy or configuration.
The deployment owner must verify the existing tables, required columns and runtime
SELECT privileges before integration. No request/startup path provisions storage.
On a fresh installation only, the authorised database owner can explicitly run:

```sh
cd backend
PYTHONPATH=. python scripts/provision_premium_status.py --apply
```

This uses the existing configured database and existing setup helpers, including
their RLS behavior. It must not run as an HTTP handler or startup hook, or under an
unverified runtime role. No credentials belong in command arguments or logs.
Missing schema/permissions fail closed rather than attempting repair. This command
does not provision checkout/purchase/webhook storage or change their lifecycle.

Rollback is a normal inverse of this code slice; no database/data rollback or user
reset is needed. Observe status latency/errors and entitlement continuity after a
separately authorised deployment. Local tests do not establish hosted performance
or the intended Production role's privileges.
