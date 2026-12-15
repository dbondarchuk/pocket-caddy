---
description: Inspect certificates Caddy is serving and how Pocket-Caddy issues or attaches site TLS.
---

# Certificates

The **Certificates** page inspects **served** certificates (TLS handshake and automation), not a full internal storage inventory.

![Certificates page](/img/certs/certs.png)

Use it to confirm hosts present a certificate after you apply site TLS settings and DNS-01 providers.

For a hostname error or a dated policy snapshot, see [Troubleshoot certificate checks](/docs/troubleshooting/certificate-checks).

## Issuing or attaching a cert

Certificates are chosen on the site form - see **[Create or edit a site](/docs/sites/creating-a-site#tls-certificate)**.

- On **create**, TLS mode, ACME challenge (DNS-01 or HTTP-01), DNS provider, and optional email override go out with **Create site**.
- On **edit**, use the **TLS certificate** card and **Apply certificate**. Routine **Save** does not change TLS policy. If a covering automation policy already exists, the UI prefers that **Existing** option.

| Challenge | When to use |
| --- | --- |
| **DNS-01** | Homelab / private networks; required for wildcards. Pick a provider under **[DNS](/docs/dns)**. |
| **HTTP-01** | Public hosts with port 80 reachable by the CA. Writes a per-host ACME policy with HTTP enabled and replaces any prior DNS-01 policy for that host. |

Optional **ACME email** on the site form overrides the default from **[Settings](/docs/settings)** for that issuance only.

### Good to know

- Module detection for DNS / security depends on the Admin API `/modules` endpoint (status may be `unknown`).
- Configure ACME email under **[Settings](/docs/settings)** and DNS credentials under **[DNS](/docs/dns)** before issuing wildcards or DNS-01 host certs.
- Caddy matches TLS automation policies in order (first match wins). A DNS provider applied under **DNS** adds a catch-all policy with no `subjects`; Pocket-Caddy keeps host-specific policies **before** that catch-all so HTTP-01 site certs are not overridden by DNS-01.
