---
description: Save DNS provider credentials in Pocket-Caddy and apply them to Caddy ACME DNS-01.
---

# DNS providers

Save a DNS provider in the UI to encrypt credentials and **apply** them into Caddy’s ACME DNS challenge config. Supported modules depend on your Caddy build (Cloudflare, Porkbun, Route53, DigitalOcean, Gandi, and others).

![DNS providers page](/img/dns/dns.png)

## Do the task

1. Open **DNS**.
2. Add or edit a provider and enter credentials.
3. Save, then apply pending Caddy changes if prompted.

### Good to know

- Credentials are encrypted at rest and never returned to the UI after save.
- Your Caddy binary must include the matching `caddy-dns/*` module.
