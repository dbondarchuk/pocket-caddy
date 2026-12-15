---
description: Understand snapshot policies and hostname lookup errors when checking site certificates.
---

# Troubleshoot certificate checks

During an [admin API outage](/docs/troubleshooting/caddy-offline), **Certificates** uses two sources.

- **TLS automation policies** shows the latest local snapshot and its date. Policies may have changed since then. If no snapshot exists, the page says the policies are unavailable.
- **Served certificates** checks up to 20 enabled HTTPS sites saved locally. Each check connects directly to the hostname on port 443.

In this example, the saved policy list is empty and the Grafana check reports `getaddrinfo ENOTFOUND`. Pocket-Caddy could not resolve `grafana.home.arpa`, so it could not check the certificate's expiry. Check DNS from the Pocket-Caddy host or container.

![Dated policy snapshot and separate DNS lookup errors for two Grafana hosts](/img/certs/offline.png)

## Check the result

Once the hostname resolves, reopen [Certificates](/docs/certs). Look for the issuer and expiry date under **Served certificates**. An empty policy list in a saved snapshot does not tell you whether the site currently serves a certificate.

If the connection error appears while testing the Caddy admin URL, [check remote admin access](/docs/troubleshooting/remote-admin) instead.
