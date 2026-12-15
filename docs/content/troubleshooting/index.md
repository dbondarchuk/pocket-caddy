---
description: Find help for Caddy connection errors, read-only sites, expired admin certificates and failed certificate checks.
---

# Troubleshooting

Choose the symptom you see in Pocket-Caddy. The admin connection and the HTTPS endpoints for your sites can fail independently.

| What you see | Where to start |
| --- | --- |
| **Caddy admin API unavailable** | [Check what still works](/docs/troubleshooting/caddy-offline) |
| **Manage** opens a read-only form or a route is missing | [Review saved sites](/docs/troubleshooting/caddy-offline#review-a-saved-site-while-offline) |
| **Offline Caddy JSON** or a disabled **Apply** button | [Identify the configuration source](/docs/troubleshooting/caddy-offline#find-the-configuration-while-offline) |
| Connection refused or an untrusted issuer | [Check the admin connection](/docs/troubleshooting/remote-admin#check-the-connection) |
| An admin certificate has expired | [Identify which certificate expired](/docs/troubleshooting/remote-admin#identify-the-expired-certificate) |
| Remote admin settings disappeared after a restart | [Restore the admin configuration](/docs/troubleshooting/remote-admin#if-the-remote-admin-configuration-is-missing) |
| **Served certificates** shows a hostname error or the policy list is empty | [Check site certificates](/docs/troubleshooting/certificate-checks) |
