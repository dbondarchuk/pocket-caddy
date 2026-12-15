---
description: Diagnose admin connection failures, distinguish client and server expiry, and restore missing remote admin settings.
---

# Recover remote admin access

## Check the connection

Start from the Pocket-Caddy host or container. Your browser may use different DNS and network settings.

- **Connection refused** (`ECONNREFUSED`). Check the host and port in **Admin API URL**. On the Caddy host, verify that Caddy is running and listening on the configured remote port. The default remote port is `2021`. The local recovery commands use `2019`.
- **Unknown issuer** (`UNABLE_TO_GET_ISSUER_CERT_LOCALLY`). For an internal admin identity, verify that **Caddy server CA certificate** contains Caddy's local root. The CA used to sign Pocket-Caddy's client certificate serves a different purpose.

The [Caddy connection guide](/docs/getting-started/onboarding#connect-caddy) includes commands to inspect the listener and export the internal root.

## Find the bootstrap preview

Open [Config](/docs/config) and scroll to **Remote admin bootstrap**. This section uses saved Pocket-Caddy credentials and works independently of the remote connection. It shows the client certificate expiry, a copyable `admin.json` fragment and a local reload command.

![Remote admin bootstrap with client expiry, admin JSON and the Caddy host command](/img/config/admin-bootstrap.png)

Before making changes, back up the active configuration on the Caddy host. Keep the backup private because it can contain credentials.

## Identify the expired certificate

Compare the **Client certificate expires** date with the current time. If that date is still in the future, check the certificate chain served by the admin endpoint and Caddy's renewal logs. The site certificates on the [Certificates](/docs/certs) page can have different expiry dates.

### If the client certificate expired

The displayed date belongs to Pocket-Caddy's client certificate. An expired client certificate also appears in the generated fragment until you replace it. Use the [onboarding guide](/docs/getting-started/onboarding) to prepare a replacement certificate and matching key. Authorize the new certificate in Caddy's `admin.remote.access_control` on the host and update Pocket-Caddy's credentials.

### If Caddy's server certificate expired

1. Check Caddy's renewal logs on the host for the failed issuer or challenge.
2. Resolve the reported issuance problem.
3. Copy the **Caddy** command from **Remote admin bootstrap**.
4. Run it on the Caddy host, in the container if needed. It requires curl and a local admin API at `http://localhost:2019`. Adjust both URLs if your listener differs.
5. Check Caddy's logs for successful renewal.
6. Click **Reload** in **Config** and confirm **Live Caddy JSON** returns.

The command forces Caddy to reload its running configuration. It does not install the preview or guarantee certificate renewal.

## If the remote admin configuration is missing

1. Copy **admin.json** from **Remote admin bootstrap**.
2. Verify the identity hostname, listener addresses, port and issuer against your deployment. Pocket-Caddy derives the hostname and port from the saved URL and assumes internal TLS when a CA is saved, otherwise ACME.
3. Merge the required fields into the host's complete configuration. Preserve existing apps, other authorized clients and any custom issuer settings.
4. Reload the merged configuration on the host using your usual deployment method.
5. Click **Reload** in **Config** to verify access.

New internal issuer previews request a 72-hour certificate lifetime. Viewing the preview leaves the running issuer unchanged.
