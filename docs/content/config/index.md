---
description: View and apply Caddy config snapshots from Pocket-Caddy.
---

# Config

The **Config** page shows Caddy configuration snapshots managed through Pocket-Caddy. Review the JSON, compare with what you expect from your sites, and apply when you have pending changes.

![Config page](/img/config/config.png)

### Good to know

- The Caddy Admin API is never proxied through Pocket-Caddy to browsers; only the control plane talks to it over mTLS.
- Prefer applying from the pending bar after site or DNS edits so snapshots stay aligned with the UI.
