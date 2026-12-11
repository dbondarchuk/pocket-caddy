# @pocket-caddy/mocks

Standalone local stand-ins for **Caddy Admin API** and **Pocket ID**, with their own SQLite files.

## Run

```bash
yarn mocks            # both
yarn mocks:caddy
yarn mocks:pocketid
yarn dev:mocks        # mocks + pocket-caddy server + web
```

Defaults: Caddy `https://localhost:20221`, Pocket ID `http://127.0.0.1:9090` (API key `dev-mock-key`, Pocket ID v3 admin API). Set `MOCK_POCKETID_API=v2` to serve the v2 paths instead.

## Data / reset

| File                     | Purpose                                 |
| ------------------------ | --------------------------------------- |
| `mocks/data/caddy.db`    | Persisted Admin config (`POST /load`)   |
| `mocks/data/pocketid.db` | Groups + OIDC clients/secrets           |
| `mocks/data/tls/`        | Mock mTLS CA / client / server PEMs     |
| `mocks/data/env.snippet` | Copy-paste seed for Pocket-Caddy `.env` |

```bash
yarn mocks:reset                 # delete both SQLite DBs (+ env.snippet)
MOCK_RESET_TLS=1 yarn mocks:reset
# or: rm mocks/data/caddy.db mocks/data/pocketid.db
```

Next start re-seeds empty defaults. Does not touch Pocket-Caddy’s own `./data` DB.
