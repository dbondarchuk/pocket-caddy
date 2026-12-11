---
description: Save DNS provider credentials in Pocket-Caddy and apply them to Caddy ACME DNS-01.
---

# DNS providers

Save DNS provider accounts in the UI. You can keep several, including more than one of the same provider. Exactly one is the default, and certificates that do not pick an account use that one. Supported modules depend on your Caddy build (Cloudflare, Porkbun, Route53, DigitalOcean, Gandi, and others).

![DNS providers page](/img/dns/dns.png)

## Do the task

1. Open **DNS**.
2. Add a provider, give it a name, and enter credentials. The first account becomes the default.
3. Edit an account the same way, or set another account as the default.

### Good to know

- Credentials are encrypted at rest and never returned to the UI after save.
- Your Caddy binary must include the matching `caddy-dns/*` module.
