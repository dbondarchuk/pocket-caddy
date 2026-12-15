---
description: Review saved sites and offline Caddy JSON while the admin API is unavailable.
---

# Caddy is offline

You open Pocket-Caddy to check a Grafana proxy and see **Caddy admin API unavailable** at the top of the page. Pocket-Caddy cannot reach the admin API, but Grafana may still be serving traffic.

![Offline banner with Reload on the right](/img/config/offline-banner.png)

1. Open [Sites](#review-a-saved-site-while-offline) to check the saved upstream. In this example, Grafana points to `http://grafana:3000`.
2. Open [Certificates](/docs/troubleshooting/certificate-checks) to see whether Pocket-Caddy can reach the site's HTTPS endpoint independently.
3. Open **Config** to identify which copy of the configuration is available before you [recover remote admin access](/docs/troubleshooting/remote-admin).

## Review a saved site while offline

When the offline banner appears, **Sites** lists locally saved sites. Routes configured outside Pocket-Caddy may be missing. The **Enabled** badge reflects the saved setting.

Find **Grafana** in the list. On desktop, the row shows the saved route from `grafana.home.arpa` to `http://grafana:3000`. **Manage** remains available while the switch and **Delete** are disabled.

![Saved Grafana proxy with Manage available on desktop](/img/sites/offline-site-desktop.png)

On a phone, **Manage** appears below the route and badges.

![Mobile Grafana row with Manage below the badges](/img/sites/offline-site-mobile.png)

Click **Manage** to review the saved settings. The message above **Name** confirms the form is read-only. You can inspect the settings, but you cannot save changes, apply a certificate or delete the site until you reconnect and reload.

![Read-only Grafana settings with the saved display name](/img/sites/offline-manage.png)

## Find the configuration while offline

If the connection fails, **Offline Caddy JSON** shows a read-only copy. The message above the editor identifies its source. In this example, the snapshot number and date tell you how old the copy is.

![Offline Caddy JSON showing a dated snapshot and disabled Apply button](/img/config/offline.png)

Pocket-Caddy uses the first available source in this order.

1. The last live configuration fetched while this page was open. Refreshing the browser clears this copy.
2. The most recent local snapshot. It can predate your last successful change.
3. The generated `admin` section alone. **Never load this as a complete configuration.** It omits your sites and other apps.

If all three are missing, check that Pocket-Caddy has a valid admin URL and client certificate. **Apply** and **Rollback** stay disabled until a live fetch succeeds.

## Reconnect

Pocket-Caddy checks the connection when you change pages and every 30 seconds while the tab is visible. After restoring access, use **Reload** in the banner to refresh the page. If the banner has already disappeared and the form is still read-only, refresh the browser tab.
