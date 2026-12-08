# @pocket-caddy/mocks

Standalone local stand-ins for **Caddy Admin API** and **Pocket ID**, with their own SQLite files.

## Run

```bash
npm run mocks            # both
npm run mocks:caddy
npm run mocks:pocketid
npm run dev:mocks        # mocks + pocket-caddy server + web
```

Defaults: Caddy `https://localhost:20221`, Pocket ID `http://127.0.0.1:9090` (API key `dev-mock-key`).

## Data / reset

| File                     | Purpose                                 |
| ------------------------ | --------------------------------------- |
| `mocks/data/caddy.db`    | Persisted Admin config (`POST /load`)   |
| `mocks/data/pocketid.db` | Groups + OIDC clients/secrets           |
| `mocks/data/tls/`        | Mock mTLS CA / client / server PEMs     |
| `mocks/data/env.snippet` | Copy-paste seed for Pocket-Caddy `.env` |

```bash
npm run mocks:reset                 # delete both SQLite DBs (+ env.snippet)
MOCK_RESET_TLS=1 npm run mocks:reset
# or: rm mocks/data/caddy.db mocks/data/pocketid.db
```

Next start re-seeds empty defaults. Does not touch Pocket-Caddy’s own `./data` DB.
