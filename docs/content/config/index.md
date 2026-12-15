---
description: Inspect live Caddy JSON, find a saved configuration during an outage, and recover remote admin access.
---

# Config

Open **Config** to inspect Caddy's running configuration or recover remote admin access. For routine changes, use [Sites](/docs/sites) or [DNS](/docs/dns).

## Review live JSON

**Live Caddy JSON** shows the full configuration returned by Caddy. **Reload** fetches it again and replaces any unsaved edits. **Apply** sends the entire edited configuration to Caddy.

![Live Caddy JSON editor with Reload and Apply](/img/config/config.png)

If you see **Offline Caddy JSON**, [check which configuration you are viewing](/docs/troubleshooting/caddy-offline#find-the-configuration-while-offline). To use **Remote admin bootstrap**, see [Recover remote admin access](/docs/troubleshooting/remote-admin).

## Restore a snapshot

**Snapshots** lists local copies taken before changes. Check the label and timestamp to find the state you want to restore.

![Snapshots with timestamps and Rollback controls](/img/config/snapshots.png)

Once connected, click **Rollback** next to the snapshot and confirm its number. Pocket-Caddy saves the current configuration before loading the selected snapshot. Review **Live Caddy JSON** afterward.
