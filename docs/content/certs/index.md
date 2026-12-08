---
description: Inspect certificates Caddy is serving and how Pocket-Caddy surfaces TLS status.
---

# Certificates

The **Certificates** page inspects **served** certificates (TLS handshake and automation), not a full internal storage inventory.

![Certificates page](/img/certs/certs.png)

Use it to confirm hosts present a certificate after you apply site TLS settings and DNS-01 providers.

### Good to know

- Module detection for DNS / security depends on the Admin API `/modules` endpoint (status may be `unknown`).
- Configure ACME email under **[Settings](/docs/settings)** and DNS credentials under **[DNS](/docs/dns)**.
