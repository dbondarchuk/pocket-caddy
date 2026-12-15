import type { FastifyInstance, FastifyReply } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { AppContext } from "../app/context.js";
import {
  createCaddyFromSettings,
  createPocketIdFromSettings,
} from "../app/context.js";
import {
  finishOidcLogin,
  formatOidcError,
  startOidcLogin,
} from "../auth/oidc.js";
import { isSupportedLocale, SUPPORTED_LOCALES } from "../auth/userPrefs.js";
import {
  CERT_MODES,
  ensureTlsPolicyForMode,
  listTlsCertOptions,
  mergeDns01TlsPolicy,
  type CertMode,
} from "../caddy/acme.js";
import {
  generateCaddyBootstrap,
  previewBootstrap,
} from "../caddy/bootstrap.js";
import {
  inspectConfiguredHosts,
  readTlsAutomation,
} from "../caddy/certificates.js";
import { CaddyClient, validateClientCertPem } from "../caddy/client.js";
import {
  countSites,
  ensureHttpServer,
  listSiteSummaries,
  normalizeDial,
  summarizeConfigDiff,
  upsertHostRoute,
} from "../caddy/config.js";
import { backupDatabase, listBackups } from "../db/backup.js";
import { getProvider } from "../dns/providers.js";
import {
  isIpOrLocalPublicUrl,
  normalizePublicHostname,
  oidcCallbackUrl,
  resolvePublicBaseUrl,
} from "./publicUrl.js";

/** Stable Caddy site id for the Pocket-Caddy UI reverse proxy. */
const POCKET_CADDY_PROXY_SITE_ID = "pocketcaddy_proxy";

const certModeSchema = z.enum(CERT_MODES as [CertMode, ...CertMode[]]);

function resolveDnsProviderConfig(
  ctx: AppContext,
  opts: {
    dnsProviderId?: string | null;
    dnsValues?: Record<string, string>;
    /** When true and id empty, pick applied/saved provider */
    auto?: boolean;
  },
): {
  dnsProviderId: string | null;
  dnsProviderConfig: Record<string, unknown> | null;
} {
  const choice = (opts.dnsProviderId ?? "").trim();
  let dnsProviderId: string | null =
    choice && choice.toLowerCase() !== "none" ? choice : null;

  if (!choice && opts.auto !== false) {
    const listed = ctx.dns.listWithStatus([]);
    dnsProviderId =
      listed.find((p) => p.isDefault)?.id ||
      listed.find((p) => p.appliedToCaddy)?.id ||
      listed[0]?.id ||
      null;
  }

  if (choice.toLowerCase() === "none") {
    return { dnsProviderId: null, dnsProviderConfig: null };
  }

  if (!dnsProviderId) {
    return { dnsProviderId: null, dnsProviderConfig: null };
  }

  if (opts.dnsValues) {
    const kind = ctx.dns.kindOf(dnsProviderId);
    const provider = kind ? getProvider(kind) : undefined;
    if (!provider) throw new Error("Unknown DNS provider");

    return {
      dnsProviderId,
      dnsProviderConfig: provider.buildProviderConfig(opts.dnsValues) as Record<
        string,
        unknown
      >,
    };
  }

  return {
    dnsProviderId,
    dnsProviderConfig: ctx.dns.getResolvedConfig(dnsProviderId),
  };
}

function publicDnsFields<T extends { fields: DnsFieldPublic[] }>(provider: T) {
  return {
    ...provider,
    fields: provider.fields.map((f) => ({
      key: f.key,
      label: f.label,
      secret: Boolean(f.secret),
      required: Boolean(f.required),
      placeholder: f.placeholder,
    })),
  };
}

type DnsFieldPublic = {
  key: string;
  label: string;
  secret?: boolean;
  required?: boolean;
  placeholder?: string;
};

/** Push a saved account into Caddy. Sends the error reply when that fails. */
async function applyDnsProvider(
  ctx: AppContext,
  reply: FastifyReply,
  id: string,
): Promise<boolean> {
  const caddy = createCaddyFromSettings(ctx.settings);
  if (!caddy) {
    reply
      .code(400)
      .send({ error: "Saved locally, but Caddy is not configured" });

    return false;
  }

  try {
    await ctx.dns.applyToCaddy(caddy, id, {
      acmeEmail: ctx.settings.getAll().acmeEmail,
    });

    return true;
  } catch (err) {
    reply
      .code(400)
      .send({ error: err instanceof Error ? err.message : String(err) });

    return false;
  } finally {
    caddy.close();
  }
}

export async function registerRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/health", async () => ({
    status: "ok",
    dev: ctx.env.NODE_ENV === "development",
  }));

  app.get("/api/ready", async (_req, reply) => {
    try {
      ctx.settings.getAll();
      return { status: "ready" };
    } catch (err) {
      return reply.code(503).send({
        status: "not_ready",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get("/api/settings", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const view = ctx.settings.publicView();
    const appProxy = ctx.sites.getMeta(POCKET_CADDY_PROXY_SITE_ID);

    return {
      ...view,
      adminBootstrap: previewBootstrap(
        view.caddyAdminUrl,
        ctx.settings.getSecret("caddy_client_cert") || "",
        ctx.settings.hasSecret("caddy_ca_cert"),
        view.acmeEmail || undefined,
      ),
      publicUrlIsIpOrLocal: isIpOrLocalPublicUrl(view.pocketCaddyDomain),
      appProxy: appProxy
        ? {
            siteId: appProxy.id,
            hostname: appProxy.hostname,
            upstream: appProxy.upstream,
          }
        : null,
    };
  });

  app.patch("/api/settings", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        caddyAdminUrl: z.string().optional(),
        pocketIdUrl: z.string().optional(),
        pocketCaddyDomain: z.string().optional(),
        acmeEmail: z.string().email().or(z.literal("")).optional(),
        authEnabled: z.boolean().optional(),
        authGroup: z.string().optional(),
        caddyClientCert: z.string().optional(),
        caddyClientKey: z.string().optional(),
        caddyCaCert: z.string().optional(),
        pocketIdApiKey: z.string().optional(),
        /** When true (default if acmeEmail changed), push email into live Caddy ACME issuers */
        applyAcmeEmail: z.boolean().optional(),
      })
      .parse(req.body);

    const previousAcmeEmail = ctx.settings.getAll().acmeEmail;
    const patch: Parameters<typeof ctx.settings.patch>[0] = {};
    if (body.caddyAdminUrl !== undefined)
      patch.caddyAdminUrl = body.caddyAdminUrl;

    if (body.pocketIdUrl !== undefined) patch.pocketIdUrl = body.pocketIdUrl;
    if (body.pocketCaddyDomain !== undefined)
      patch.pocketCaddyDomain = body.pocketCaddyDomain;

    if (body.acmeEmail !== undefined) patch.acmeEmail = body.acmeEmail.trim();
    if (body.authEnabled !== undefined) patch.authEnabled = body.authEnabled;
    if (body.authGroup !== undefined) patch.authGroup = body.authGroup;

    if (Object.keys(patch).length) ctx.settings.patch(patch);

    if (body.caddyClientCert)
      ctx.settings.setSecret("caddy_client_cert", body.caddyClientCert);

    if (body.caddyClientKey)
      ctx.settings.setSecret("caddy_client_key", body.caddyClientKey);

    if (body.caddyCaCert)
      ctx.settings.setSecret("caddy_ca_cert", body.caddyCaCert);

    if (body.pocketIdApiKey)
      ctx.settings.setSecret("pocket_id_api_key", body.pocketIdApiKey);

    const nextAcmeEmail = ctx.settings.getAll().acmeEmail;
    const shouldApplyAcme =
      body.applyAcmeEmail !== false &&
      body.acmeEmail !== undefined &&
      nextAcmeEmail !== previousAcmeEmail;

    let acmeEmailApplied = false;
    if (shouldApplyAcme) {
      const caddy = createCaddyFromSettings(ctx.settings);
      if (caddy) {
        try {
          const { setAcmeEmailInConfig } = await import("../caddy/config.js");
          const before = await caddy.getConfig();
          const { config, changed } = setAcmeEmailInConfig(
            before as Record<string, unknown>,
            nextAcmeEmail,
          );

          if (changed) {
            await caddy.loadConfig(config);
            acmeEmailApplied = true;
          }
        } finally {
          caddy.close();
        }
      }
    }

    ctx.audit.record(
      "settings.update",
      {
        keys: Object.keys(body).filter((k) => !/key|cert|secret/i.test(k)),
        acmeEmailApplied,
      },
      req.sessionUser?.email ?? undefined,
    );

    const view = ctx.settings.publicView();
    const appProxy = ctx.sites.getMeta(POCKET_CADDY_PROXY_SITE_ID);

    return {
      ...view,
      acmeEmailApplied,
      publicUrlIsIpOrLocal: isIpOrLocalPublicUrl(view.pocketCaddyDomain),
      appProxy: appProxy
        ? {
            siteId: appProxy.id,
            hostname: appProxy.hostname,
            upstream: appProxy.upstream,
          }
        : null,
    };
  });

  // --- Onboarding ---
  app.get("/api/onboarding", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    return ctx.onboarding.get();
  });

  app.patch("/api/onboarding", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        step: z
          .enum(["welcome", "caddy", "pocketid", "auth", "complete"])
          .optional(),
        status: z.enum(["in_progress", "completed"]).optional(),
        data: z.record(z.unknown()).optional(),
      })
      .parse(req.body);

    const state = ctx.onboarding.update(body);
    if (body.status === "completed" || body.step === "complete") {
      ctx.settings.patch({ onboardingComplete: true });
    }

    return state;
  });

  // --- Caddy ---
  app.post("/api/caddy/test", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        adminUrl: z.string().url().optional(),
        clientCert: z.string().optional(),
        clientKey: z.string().optional(),
        caCert: z.string().optional(),
        save: z.boolean().optional(),
      })
      .parse(req.body ?? {});

    const adminUrl = body.adminUrl || ctx.settings.getAll().caddyAdminUrl;

    const clientCert =
      body.clientCert || ctx.settings.getSecret("caddy_client_cert") || "";

    const clientKey =
      body.clientKey || ctx.settings.getSecret("caddy_client_key") || "";

    // Explicit caCert (including "") overrides stored value so a wrong bootstrap CA can be cleared.
    const caCert =
      body.caCert !== undefined
        ? body.caCert.trim() || undefined
        : ctx.settings.getSecret("caddy_ca_cert") || undefined;

    if (!adminUrl || !clientCert || !clientKey) {
      return reply
        .code(400)
        .send({ error: "adminUrl, clientCert, and clientKey are required" });
    }

    const certCheck = validateClientCertPem(clientCert);
    if (!certCheck.ok) {
      return reply
        .code(400)
        .send({ error: `Invalid client cert: ${certCheck.error}` });
    }

    const client = new CaddyClient({
      adminUrl,
      clientCertPem: clientCert,
      clientKeyPem: clientKey,
      caCertPem: caCert,
    });

    try {
      const diag = await client.diagnose();
      if (diag.ok && body.save) {
        ctx.settings.patch({ caddyAdminUrl: adminUrl });
        if (body.clientCert)
          ctx.settings.setSecret("caddy_client_cert", clientCert);

        if (body.clientKey)
          ctx.settings.setSecret("caddy_client_key", clientKey);

        if (body.caCert !== undefined) {
          if (caCert) ctx.settings.setSecret("caddy_ca_cert", caCert);
          else ctx.settings.deleteSecret("caddy_ca_cert");
        }

        ctx.audit.record("caddy.connected", {
          version: diag.version,
          hasCaddySecurity: diag.hasCaddySecurity,
        });
      }

      return diag;
    } finally {
      client.close();
    }
  });

  app.post("/api/caddy/bootstrap", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        adminIdentity: z.string().min(1),
        remoteListen: z.string().optional(),
        identityMode: z.enum(["internal", "acme"]).optional(),
        acmeEmail: z.string().email().optional(),
        saveClientCreds: z.boolean().optional(),
      })
      .parse(req.body);

    const acmeEmail =
      body.acmeEmail?.trim() || ctx.settings.getAll().acmeEmail || undefined;

    if (body.identityMode === "acme" && !acmeEmail) {
      return reply.code(400).send({
        error: "ACME email is required when identity mode is Public ACME",
      });
    }

    const result = generateCaddyBootstrap({
      adminIdentity: body.adminIdentity,
      remoteListen: body.remoteListen,
      identityMode: body.identityMode,
      acmeEmail,
    });

    if (body.saveClientCreds !== false) {
      ctx.settings.setSecret("caddy_client_cert", result.clientCertPem);
      ctx.settings.setSecret("caddy_client_key", result.clientKeyPem);
      // Clear any previous server CA — the bootstrap CA signs the *client*
      // cert and must not be used as the trust store for Caddy's server cert.
      ctx.settings.deleteSecret("caddy_ca_cert");
      const port = (body.remoteListen ?? ":2021").replace(/^:/, "");
      const settingsPatch: Parameters<typeof ctx.settings.patch>[0] = {
        caddyAdminUrl:
          result.adminUrl || `https://${body.adminIdentity}:${port}`,
      };

      if (acmeEmail) settingsPatch.acmeEmail = acmeEmail;
      ctx.settings.patch(settingsPatch);
    } else if (acmeEmail) {
      ctx.settings.patch({ acmeEmail });
    }

    ctx.onboarding.update({
      step: "caddy",
      data: {
        caddyTab: "bootstrap",
        adminIdentity: body.adminIdentity,
        identityMode: body.identityMode ?? "internal",
        acmeEmail: acmeEmail ?? "",
        bootstrap: {
          generated: true,
          adminUrl: result.adminUrl,
          caddyJson: result.caddyJson,
          steps: result.steps,
          instructions: result.instructions,
          identityMode: body.identityMode ?? "internal",
          adminIdentity: body.adminIdentity,
          acmeEmail: acmeEmail ?? "",
        },
      },
    });

    ctx.audit.record("caddy.bootstrap_generated", {
      adminIdentity: body.adminIdentity,
    });

    return {
      clientCertPem: result.clientCertPem,
      clientKeyPem: result.clientKeyPem,
      caCertPem: result.caCertPem,
      clientPublicKeyDerBase64: result.clientPublicKeyDerBase64,
      caddyJson: result.caddyJson,
      instructions: result.instructions,
      steps: result.steps,
      adminUrl: result.adminUrl,
      credentialsSaved: body.saveClientCreds !== false,
    };
  });

  app.get("/api/caddy/setup-state", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const settings = ctx.settings.getAll();
    const onboarding = ctx.onboarding.get();
    return {
      caddyAdminUrl: settings.caddyAdminUrl,
      hasClientCert: ctx.settings.hasSecret("caddy_client_cert"),
      hasClientKey: ctx.settings.hasSecret("caddy_client_key"),
      hasCaCert: ctx.settings.hasSecret("caddy_ca_cert"),
      onboardingData: onboarding.data,
      step: onboarding.step,
    };
  });

  app.get("/api/caddy/config", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const client = createCaddyFromSettings(ctx.settings);
    if (!client) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      return await client.getConfig();
    } finally {
      client.close();
    }
  });

  app.get("/api/caddy/status", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const client = createCaddyFromSettings(ctx.settings);
    if (!client) {
      return { connected: false };
    }

    try {
      const diag = await client.diagnose();
      return { connected: diag.ok, ...diag };
    } finally {
      client.close();
    }
  });

  // --- Pocket ID ---
  app.post("/api/pocketid/test", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        url: z.string().url().optional(),
        apiKey: z.string().optional(),
        save: z.boolean().optional(),
      })
      .parse(req.body ?? {});

    const url = body.url || ctx.settings.getAll().pocketIdUrl;
    const apiKey =
      body.apiKey || ctx.settings.getSecret("pocket_id_api_key") || "";

    if (!url || !apiKey) {
      return reply.code(400).send({ error: "url and apiKey are required" });
    }

    const { PocketIdClient } = await import("../pocketid/client.js");
    const client = new PocketIdClient(url, apiKey);
    const result = await client.validate();
    let groups: unknown[] = [];
    if (result.ok) {
      groups = await client.listGroups();
      if (body.save) {
        ctx.settings.patch({ pocketIdUrl: url });
        ctx.settings.setSecret("pocket_id_api_key", apiKey);
        ctx.audit.record("pocketid.connected", {});
      }
    }

    return { ...result, groups };
  });

  app.get("/api/pocketid/groups", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const client = createPocketIdFromSettings(ctx.settings);
    if (!client)
      return reply.code(400).send({ error: "Pocket ID not configured" });

    return client.listGroups();
  });

  app.get("/api/pocketid/oidc-clients", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const client = createPocketIdFromSettings(ctx.settings);
    if (!client)
      return reply.code(400).send({ error: "Pocket ID not configured" });

    try {
      const list = await client.listOidcClients();
      return Promise.all(
        list
          .filter((c) => !c.disabled)
          .map(async (c) => ({
            id: c.id,
            name: c.name,
            isPublic: Boolean(c.isPublic),
            callbackURLs: c.callbackURLs ?? [],
            hasLogo: Boolean(c.hasLogo),
            hasDarkLogo: Boolean(c.hasDarkLogo),
            logoUrl: c.hasLogo ? await client.clientLogoUrl(c.id, true) : null,
          })),
      );
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get("/api/pocketid/logo-presets", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const client = createPocketIdFromSettings(ctx.settings);
    if (!client)
      return reply.code(400).send({ error: "Pocket ID not configured" });

    const q = z
      .object({ search: z.string().optional() })
      .parse(req.query ?? {});

    try {
      return await client.searchLogoPresets(q.search ?? "");
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post("/api/pocketid/provision-proxy", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        publicHostname: z.string().min(1),
        upstream: z.string().min(1),
        dnsProviderId: z.string().optional(),
        dnsValues: z.record(z.string()).optional(),
        wildcard: z.boolean().optional(),
      })
      .parse(req.body);

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      let config = await caddy.getConfig();
      config = ensureHttpServer(config);
      // Stable id — re-provision updates this site instead of creating another.
      const siteId = "pocketid_proxy";
      const hostname = body.publicHostname.trim().toLowerCase();
      config = upsertHostRoute(config, {
        id: siteId,
        hostname,
        upstream: body.upstream,
        handlers: [
          {
            handler: "reverse_proxy",
            upstreams: [{ dial: normalizeDial(body.upstream) }],
          },
        ],
      });

      if (body.dnsProviderId && body.dnsValues) {
        const provider = getProvider(body.dnsProviderId);
        if (!provider) {
          return reply.code(400).send({ error: "Unknown DNS provider" });
        }

        mergeDns01TlsPolicy(config, {
          hostname,
          wildcard: body.wildcard,
          email: ctx.settings.getAll().acmeEmail,
          dnsProvider: provider.buildProviderConfig(body.dnsValues) as Record<
            string,
            unknown
          >,
        });
      }

      await caddy.loadConfig(config);
      ctx.sites.rememberPlainProxy({
        siteId,
        hostname,
        upstream: body.upstream,
        name: "Pocket ID",
      });

      ctx.settings.patch({
        pocketIdUrl:
          ctx.settings.getAll().pocketIdUrl ||
          `http://${normalizeDial(body.upstream)}`,
      });

      ctx.audit.record("pocketid.proxy_provisioned", {
        hostname,
        siteId,
      });

      return { ok: true, hostname, siteId };
    } finally {
      caddy.close();
    }
  });

  /**
   * Switch Pocket-Caddy from an IP / LAN URL to a public DNS hostname:
   * create/update the Caddy reverse proxy, save public URL, and re-link OIDC.
   */
  app.post("/api/app/provision-public-domain", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        publicHostname: z.string().min(1),
        /** Where Caddy reaches Pocket-Caddy (e.g. 192.168.1.10:8080). */
        upstream: z.string().min(1),
        /**
         * DNS provider for ACME DNS-01 (e.g. porkbun). Uses saved credentials.
         * Empty / omitted → use the provider already applied in DNS settings,
         * else the first saved provider. Pass "none" to skip DNS-01.
         */
        dnsProviderId: z.string().optional(),
        dnsValues: z.record(z.string()).optional(),
        /** @deprecated use certMode=new_wildcard */
        wildcard: z.boolean().optional(),
        certMode: certModeSchema.optional(),
        certSubjects: z.array(z.string()).optional(),
        /**
         * Update / create the Pocket-Caddy OIDC client for the new public URL.
         * Defaults to true when Pocket ID is configured.
         */
        provisionOidc: z.boolean().optional(),
        /** Reuse an existing Pocket ID OIDC client id when re-linking. */
        clientId: z.string().optional(),
      })
      .parse(req.body);

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    let hostname: string;
    try {
      hostname = normalizePublicHostname(body.publicHostname);
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }

    const publicUrl = `https://${hostname}`;
    const siteId = POCKET_CADDY_PROXY_SITE_ID;
    const settings = ctx.settings.getAll();
    const wantOidc =
      body.provisionOidc ??
      Boolean(
        settings.pocketIdUrl && ctx.settings.hasSecret("pocket_id_api_key"),
      );

    const certMode: CertMode =
      body.certMode ?? (body.wildcard ? "new_wildcard" : "new_host");

    try {
      let config = await caddy.getConfig();
      config = ensureHttpServer(config);
      config = upsertHostRoute(config, {
        id: siteId,
        hostname,
        upstream: body.upstream,
        handlers: [
          {
            handler: "reverse_proxy",
            upstreams: [{ dial: normalizeDial(body.upstream) }],
          },
        ],
      });

      let dnsProviderId: string | null = null;
      let dnsProviderConfig: Record<string, unknown> | null = null;
      try {
        const resolved = resolveDnsProviderConfig(ctx, {
          dnsProviderId: body.dnsProviderId,
          dnsValues: body.dnsValues,
          auto: true,
        });

        dnsProviderId = resolved.dnsProviderId;
        dnsProviderConfig = resolved.dnsProviderConfig;
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }

      let certSubjects: string[] = body.certSubjects ?? [];
      try {
        const tls = ensureTlsPolicyForMode(config, {
          hostname,
          mode: certMode,
          dnsProvider: dnsProviderConfig,
          email: settings.acmeEmail,
          certSubjects: body.certSubjects,
        });

        config = tls.config;
        certSubjects = tls.subjects;
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }

      const tlsMode =
        certMode === "new_wildcard" ||
        (certMode === "new_host" && Boolean(dnsProviderConfig))
          ? "dns01"
          : certMode.startsWith("existing")
            ? "existing"
            : "http01";

      await caddy.loadConfig(config);
      ctx.sites.rememberPlainProxy({
        siteId,
        hostname,
        upstream: body.upstream,
        name: "Pocket-Caddy",
        certMode,
        certSubjects,
      });

      ctx.settings.patch({ pocketCaddyDomain: publicUrl });

      let oidc: {
        clientId: string;
        redirectUri: string;
        reused: boolean;
        /** All registered callbacks after update (IP + public domain kept). */
        callbackURLs: string[];
      } | null = null;

      if (wantOidc) {
        const pocket = createPocketIdFromSettings(ctx.settings);
        if (!pocket) {
          return reply.code(400).send({
            error:
              "Pocket ID is required to bootstrap OIDC for the public domain. Connect Pocket ID first, or set provisionOidc: false.",
          });
        }

        const redirectUri = oidcCallbackUrl(publicUrl);
        // Keep the previous (often IP) callback so LAN access still works.
        const previousBase = settings.pocketCaddyDomain?.trim() || "";
        const previousRedirect =
          previousBase && previousBase.replace(/\/+$/, "") !== publicUrl
            ? oidcCallbackUrl(previousBase)
            : null;

        const requestedId =
          body.clientId?.trim() || settings.oidcClientId?.trim() || "";

        let clientId = requestedId;
        let reused = false;
        let secret: string | undefined;
        let callbackURLs = [redirectUri];

        if (clientId) {
          reused = true;
          // Append public callback; existing IP/local callbacks stay registered.
          let updated = await pocket.ensureCallbackUrl(
            clientId,
            redirectUri,
            publicUrl,
          );

          if (previousRedirect && previousRedirect !== redirectUri) {
            updated = await pocket.ensureCallbackUrl(
              clientId,
              previousRedirect,
            );
          }

          callbackURLs = Array.isArray(updated.callbackURLs)
            ? updated.callbackURLs
            : [redirectUri];

          secret = ctx.settings.getSecret("oidc_client_secret") || undefined;
          if (!secret || clientId !== settings.oidcClientId) {
            secret = (await pocket.createClientSecret(clientId)).secret;
          }
        } else {
          const callbacks = previousRedirect
            ? [previousRedirect, redirectUri]
            : [redirectUri];

          // Skip Pocket ID logos for now — app chrome uses the pass-key mark locally.
          const created = await pocket.createOidcClient({
            name: "Pocket-Caddy",
            callbackURLs: callbacks,
            launchURL: publicUrl,
            skipConsent: true,
          });

          clientId = created.id;
          callbackURLs = callbacks;
          secret =
            created.createdSecret?.secret ||
            (await pocket.createClientSecret(created.id)).secret;
        }

        ctx.settings.setSecret("oidc_client_secret", secret);
        ctx.settings.patch({
          oidcClientId: clientId,
          pocketCaddyDomain: publicUrl,
          // Don't clear verification while auth is enforced — that 503s the UI.
          // When auth is off, require a fresh test login on the new hostname.
          ...(settings.authEnabled ? {} : { authVerified: false }),
        });

        oidc = { clientId, redirectUri, reused, callbackURLs };
      }

      ctx.audit.record("app.public_domain_provisioned", {
        hostname,
        siteId,
        publicUrl,
        oidcClientId: oidc?.clientId ?? null,
      });

      const nextSteps = [
        tlsMode === "existing"
          ? `Reusing TLS policy subjects: ${certSubjects.join(", ")}`
          : tlsMode === "dns01"
            ? `TLS ${certMode} via DNS-01 (${dnsProviderId}) — wait a minute for the cert, then open ${publicUrl}`
            : `TLS uses HTTP-01 — ensure port 80 reaches Caddy, wait for the cert, then open ${publicUrl}`,
      ];

      if (oidc) {
        nextSteps.push(
          settings.authEnabled
            ? "Sign in again on the new URL to confirm OIDC callbacks"
            : "Test Pocket ID login, then enable auth if desired",
        );
      } else {
        nextSteps.push("Provision OIDC from Settings when ready");
      }

      return {
        ok: true,
        hostname,
        siteId,
        publicUrl,
        tlsMode,
        certMode,
        certSubjects,
        dnsProviderId,
        oidc,
        nextSteps,
      };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      caddy.close();
    }
  });

  // --- Auth / OIDC for Pocket-Caddy itself ---
  app.post("/api/auth/provision-oidc", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        groupId: z.string().optional(),
        groupName: z.string().optional(),
        /** Reuse an existing Pocket ID OIDC client instead of creating another. */
        clientId: z.string().optional(),
        /** Mint a new secret even when reusing the current client (default true). */
        rotateClientSecret: z.boolean().optional().default(true),
        /**
         * Public URL the user used to open Pocket-Caddy (window.location.origin).
         * Callback / launch URL must match this, not an internal listen address.
         */
        publicUrl: z.string().optional(),
      })
      .parse(req.body ?? {});

    const settings = ctx.settings.getAll();
    const pocket = createPocketIdFromSettings(ctx.settings);
    if (!pocket) {
      return reply.code(400).send({ error: "Pocket ID not configured" });
    }

    let launchURL: string;
    try {
      launchURL = resolvePublicBaseUrl(req, {
        preferred: body.publicUrl,
        fallback: settings.pocketCaddyDomain,
      });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }

    const redirectUri = oidcCallbackUrl(launchURL);
    const requestedId = body.clientId?.trim() || "";
    let clientId = requestedId;
    let secret: string | undefined;
    let reused = false;

    if (clientId) {
      reused = true;
      await pocket.ensureCallbackUrl(clientId, redirectUri, launchURL);
      if (body.rotateClientSecret) {
        secret = (await pocket.createClientSecret(clientId)).secret;
      } else {
        secret = ctx.settings.getSecret("oidc_client_secret") || undefined;
        if (!secret || clientId !== settings.oidcClientId) {
          secret = (await pocket.createClientSecret(clientId)).secret;
        }
      }
    } else {
      // Skip Pocket ID logos for now — app chrome uses the pass-key mark locally.
      const created = await pocket.createOidcClient({
        name: "Pocket-Caddy",
        callbackURLs: [redirectUri],
        launchURL,
        skipConsent: true,
      });

      clientId = created.id;
      secret =
        created.createdSecret?.secret ||
        (await pocket.createClientSecret(created.id)).secret;
    }

    if (body.groupId) {
      await pocket.updateAllowedGroups(clientId, [body.groupId]);
    }

    ctx.settings.setSecret("oidc_client_secret", secret);
    // Prefer group name — OIDC "groups" claims are names, not ids.
    const authGroup =
      body.groupName?.trim() || body.groupId?.trim() || settings.authGroup;

    ctx.settings.patch({
      oidcClientId: clientId,
      authGroup,
      authVerified: false,
      // Persist the URL the user actually used so login/callback stay in sync.
      pocketCaddyDomain: launchURL,
    });

    ctx.audit.record("auth.oidc_provisioned", {
      clientId,
      reused,
      launchURL,
    });

    return { clientId, redirectUri, reused, publicUrl: launchURL };
  });

  app.get("/api/auth/login", async (req, reply) => {
    const settings = ctx.settings.getAll();
    const secret = ctx.settings.getSecret("oidc_client_secret");
    if (!settings.oidcClientId || !secret || !settings.pocketIdUrl) {
      return reply.code(400).send({ error: "OIDC is not configured" });
    }

    let publicBase: string;
    try {
      publicBase = resolvePublicBaseUrl(req, {
        fallback: settings.pocketCaddyDomain,
      });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }

    const redirectUri = oidcCallbackUrl(publicBase);
    const start = await startOidcLogin({
      issuerUrl: settings.pocketIdUrl,
      clientId: settings.oidcClientId,
      clientSecret: secret,
      redirectUri,
    });

    // stash verifier in cookie
    reply.setCookie(
      "pc_oidc",
      `${start.state}:${start.codeVerifier}:${start.nonce}`,
      {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: publicBase.startsWith("https"),
        maxAge: 600,
      },
    );

    return reply.redirect(start.authorizationUrl);
  });

  app.get("/api/auth/callback", async (req, reply) => {
    const settings = ctx.settings.getAll();
    const secret = ctx.settings.getSecret("oidc_client_secret");
    if (!settings.oidcClientId || !secret || !settings.pocketIdUrl) {
      return reply.code(400).send("OIDC is not configured");
    }

    let publicBase: string;
    try {
      publicBase = resolvePublicBaseUrl(req, {
        fallback: settings.pocketCaddyDomain,
      });
    } catch (err) {
      return reply
        .code(400)
        .send(err instanceof Error ? err.message : String(err));
    }

    const redirectUri = oidcCallbackUrl(publicBase);
    const url = new URL(req.url, publicBase);
    try {
      const user = await finishOidcLogin(
        {
          issuerUrl: settings.pocketIdUrl,
          clientId: settings.oidcClientId,
          clientSecret: secret,
          redirectUri,
        },
        url,
      );

      const session = ctx.sessions.create({
        userSub: user.sub,
        email: user.email,
        name: user.name,
        groups: user.groups,
      });

      ctx.settings.patch({ authVerified: true });
      reply.clearCookie("pc_oidc", { path: "/" });
      reply.setCookie("pc_session", session.id, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: publicBase.startsWith("https"),
        maxAge: 60 * 60 * 12,
      });

      ctx.audit.record("auth.login", { sub: user.sub }, user.email);

      // During setup, land back on the Auth step with a verified flag.
      const onboarding = ctx.onboarding.get();
      if (!settings.onboardingComplete && onboarding.status !== "completed") {
        return reply.redirect("/?setup_auth=verified");
      }

      return reply.redirect("/");
    } catch (err) {
      const message = formatOidcError(err);
      ctx.audit.record("auth.login_failed", {
        error: message,
        callbackBase: publicBase,
        redirectUri,
      });

      return reply.code(401).send(message);
    }
  });

  app.get("/api/auth/me", async (req) => {
    const settings = ctx.settings.getAll();
    const locale = req.sessionUser
      ? ctx.userPrefs.getLocale(req.sessionUser.userSub)
      : null;

    return {
      authEnabled: settings.authEnabled,
      authVerified: settings.authVerified,
      user: req.sessionUser
        ? {
            sub: req.sessionUser.userSub,
            email: req.sessionUser.email,
            name: req.sessionUser.name,
            groups: req.sessionUser.groups,
            csrfToken: req.sessionUser.csrfToken,
            locale,
          }
        : null,
    };
  });

  app.patch("/api/auth/prefs", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = (req.body ?? {}) as { locale?: string };
    const locale = typeof body.locale === "string" ? body.locale.trim() : "";
    if (!isSupportedLocale(locale)) {
      return reply.code(400).send({
        error: `Unsupported locale. Use: ${SUPPORTED_LOCALES.join(", ")}`,
      });
    }

    const saved = ctx.userPrefs.setLocale(req.sessionUser!.userSub, locale);
    ctx.audit.record(
      "auth.prefs.update",
      { locale: saved },
      req.sessionUser!.email ?? undefined,
    );

    return { locale: saved };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    if (req.sessionUser) {
      ctx.sessions.destroy(req.sessionUser.id);
      ctx.audit.record("auth.logout", {}, req.sessionUser.email ?? undefined);
    }

    reply.clearCookie("pc_session", { path: "/" });
    return { ok: true };
  });

  app.post("/api/auth/enable", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const settings = ctx.settings.getAll();
    if (!settings.authVerified || !settings.oidcClientId) {
      return reply
        .code(400)
        .send({ error: "Verify OIDC login before enabling authentication" });
    }

    ctx.settings.patch({ authEnabled: true });
    ctx.audit.record("auth.enabled", {});
    return ctx.settings.publicView();
  });

  app.post("/api/auth/disable", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    ctx.settings.patch({ authEnabled: false });
    ctx.audit.record("auth.disabled", {}, req.sessionUser?.email ?? undefined);

    return ctx.settings.publicView();
  });

  // --- Dashboard / sites ---
  app.get("/api/dashboard", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const caddy = createCaddyFromSettings(ctx.settings);
    const audit = ctx.audit.list(20);
    try {
      const diag = await caddy?.diagnose();
      const config =
        caddy && diag?.ok ? await caddy.getConfig().catch(() => null) : null;

      const siteList = config
        ? listSiteSummaries(config)
        : ctx.sites.listMeta().map(({ id, hostname }) => ({
            id,
            hosts: [hostname],
            handlers: [],
          }));

      return {
        caddy: { ...diag, connected: Boolean(config) },
        sites: config ? countSites(config) : siteList.length,
        siteList,
        audit,
      };
    } finally {
      caddy?.close();
    }
  });

  app.get("/api/sites", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const caddy = createCaddyFromSettings(ctx.settings);
    try {
      const result = await ctx.sites.listCombined(caddy);
      const { view } = req.query as { view?: string };
      return view === "status" ? result : result.sites;
    } finally {
      caddy?.close();
    }
  });

  app.post(
    "/api/sites/import/npm",
    { bodyLimit: 32 * 1024 * 1024 },
    async (req, reply) => {
      await app.requireSession(req, reply);
      if (reply.sent) return;

      app.requireCsrf(req, reply);
      if (reply.sent) return;

      const body = z
        .object({
          sqliteBase64: z.string().min(1),
          dryRun: z.boolean().optional().default(false),
          skipExisting: z.boolean().optional().default(true),
          /** Map Authentik NPM advanced_config hosts to forward_auth */
          mapAuthentikToForwardAuth: z.boolean().optional().default(false),
          /** Find/create Pocket ID OIDC for those forward_auth hosts */
          autoProvisionForwardAuthOidc: z.boolean().optional().default(false),
          /** When set, only import these hostnames from the preview set */
          hostnames: z.array(z.string()).optional(),
        })
        .parse(req.body);

      let buf: Buffer;
      try {
        buf = Buffer.from(body.sqliteBase64, "base64");
      } catch {
        return reply.code(400).send({ error: "Invalid base64 SQLite payload" });
      }

      if (buf.length < 100) {
        return reply
          .code(400)
          .send({ error: "File too small to be a SQLite database" });
      }

      // SQLite magic header
      if (buf.subarray(0, 16).toString("utf8") !== "SQLite format 3\0") {
        return reply.code(400).send({
          error: "File is not a SQLite database (expected NPM database.sqlite)",
        });
      }

      let preview;
      try {
        const { parseNpmSqliteBuffer } = await import("../import/npm.js");
        preview = parseNpmSqliteBuffer(buf);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }

      const selected = body.hostnames?.length
        ? new Set(body.hostnames.map((h) => h.trim().toLowerCase()))
        : null;

      const sites = selected
        ? preview.sites.filter((s) => selected.has(s.hostname.toLowerCase()))
        : preview.sites;

      if (body.dryRun) {
        const existing = new Set(
          ctx.sites.listMeta().map((m) => m.hostname.trim().toLowerCase()),
        );

        return {
          dryRun: true,
          summary: preview.summary,
          warnings: preview.warnings,
          sites: sites.map((s) => ({
            ...s,
            alreadyExists: existing.has(s.hostname.toLowerCase()),
          })),
        };
      }

      const caddy = createCaddyFromSettings(ctx.settings);
      if (!caddy)
        return reply.code(400).send({ error: "Caddy not configured" });

      if (body.autoProvisionForwardAuthOidc) {
        const diag = await caddy.diagnose();
        if (diag.ok && diag.hasCaddySecurity === false) {
          caddy.close();
          return reply.code(400).send({
            error:
              "caddy-security module not detected. Build Caddy with github.com/greenpau/caddy-security before auto-provisioning forward auth.",
          });
        }
      }

      try {
        const pocket = createPocketIdFromSettings(ctx.settings);
        const result = await ctx.sites.importPlainSites({
          caddy,
          inputs: sites,
          skipExisting: body.skipExisting,
          mapAuthentikToForwardAuth: body.mapAuthentikToForwardAuth,
          autoProvisionForwardAuthOidc: body.autoProvisionForwardAuthOidc,
          pocketId: pocket,
          pocketIdIssuer: ctx.settings.getAll().pocketIdUrl,
          settings: ctx.settings,
          actor: req.sessionUser?.email ?? undefined,
        });

        return {
          dryRun: false,
          summary: preview.summary,
          warnings: preview.warnings,
          ...result,
        };
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        caddy.close();
      }
    },
  );

  app.post("/api/sites", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        hostname: z.string().min(1),
        name: z.string().max(50).optional(),
        iconUrl: z.string().url().or(z.literal("")).optional(),
        darkIconUrl: z.string().url().or(z.literal("")).optional(),
        kind: z.enum(["proxy", "redirect"]).optional().default("proxy"),
        upstream: z.string().optional().default(""),
        redirectUrl: z.string().optional().default(""),
        redirectPreservePath: z.boolean().optional().default(true),
        redirectStatusCode: z
          .union([
            z.literal(301),
            z.literal(302),
            z.literal(307),
            z.literal(308),
          ])
          .optional()
          .default(302),
        authMode: z
          .enum(["none", "app_oidc", "forward_auth"])
          .optional()
          .default("none"),
        protectMode: z.enum(["all", "include", "exclude"]).optional(),
        pathPatterns: z.array(z.string()).optional(),
        allowedGroupIds: z.array(z.string()).optional(),
        bootstrapOidc: z.boolean().optional(),
        oidcCallbackURLs: z.array(z.string()).optional(),
        oidcClientName: z.string().optional(),
        pocketIdClientId: z.string().optional(),
        rotateClientSecret: z.boolean().optional(),
        sslEnabled: z.boolean().optional().default(true),
        enabled: z.boolean().optional().default(true),
        websockets: z.boolean().optional().default(true),
        forceSsl: z.boolean().optional().default(true),
        hsts: z.boolean().optional().default(false),
        rootRedirect: z.string().optional().default(""),
        customHeaders: z
          .array(
            z.object({
              name: z.string(),
              value: z.string(),
            }),
          )
          .optional()
          .default([]),
        headerDebugEnabled: z.boolean().optional().default(false),
        certMode: certModeSchema.optional(),
        certSubjects: z.array(z.string()).optional(),
        dnsProviderId: z.string().optional(),
        /** Optional ACME email override for this site’s new certificate */
        acmeEmail: z.string().email().or(z.literal("")).optional(),
      })
      .superRefine((val, ctx) => {
        if (val.kind === "redirect") {
          if (!val.redirectUrl?.trim()) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "redirectUrl is required for redirect sites",
              path: ["redirectUrl"],
            });
          }
        } else if (!val.upstream?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "upstream is required for proxy sites",
            path: ["upstream"],
          });
        }
      })
      .parse(req.body);

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    if (body.authMode === "forward_auth") {
      const diag = await caddy.diagnose();
      if (diag.ok && diag.hasCaddySecurity === false) {
        caddy.close();
        return reply.code(400).send({
          error:
            "caddy-security module not detected. Build Caddy with github.com/greenpau/caddy-security",
        });
      }
    }

    let dnsProvider: Record<string, unknown> | null = null;
    try {
      // Explicit "none" → HTTP-01; omitted id → auto DNS if configured.
      dnsProvider = resolveDnsProviderConfig(ctx, {
        dnsProviderId: body.dnsProviderId,
        auto: body.dnsProviderId === undefined,
      }).dnsProviderConfig;
    } catch (err) {
      caddy.close();
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      const pocket = createPocketIdFromSettings(ctx.settings);
      const acmeEmail =
        body.acmeEmail?.trim() || ctx.settings.getAll().acmeEmail || null;

      const result = await ctx.sites.createSite({
        caddy,
        pocketId: pocket,
        pocketIdIssuer: ctx.settings.getAll().pocketIdUrl,
        settings: ctx.settings,
        input: {
          ...body,
          dnsProvider,
          acmeEmail,
        },
        actor: req.sessionUser?.email ?? undefined,
      });

      return result;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      caddy.close();
    }
  });

  app.get("/api/sites/:id", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    const meta = ctx.sites.getMeta(id);
    if (!meta) return reply.code(404).send({ error: "Site not found" });

    const withStatus = (req.query as { view?: string }).view === "status";
    const needsUpstream = meta.kind !== "redirect" && !meta.upstream;
    if (!withStatus && !needsUpstream) return meta;

    const caddy = createCaddyFromSettings(ctx.settings);
    try {
      const config = caddy ? await caddy.getConfig().catch(() => null) : null;
      const dial =
        config && needsUpstream
          ? extractUpstreamDial(config, meta.id, meta.hostname)
          : null;

      const site = dial ? { ...meta, upstream: dial } : meta;

      return withStatus ? { site, offline: !config } : site;
    } finally {
      caddy?.close();
    }
  });

  app.patch("/api/sites/:id", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    const body = z
      .object({
        hostname: z.string().min(1).optional(),
        name: z.string().max(50).optional(),
        iconUrl: z.string().url().or(z.literal("")).optional(),
        darkIconUrl: z.string().url().or(z.literal("")).optional(),
        kind: z.enum(["proxy", "redirect"]).optional(),
        upstream: z.string().min(1).optional(),
        redirectUrl: z.string().optional(),
        redirectPreservePath: z.boolean().optional(),
        redirectStatusCode: z
          .union([
            z.literal(301),
            z.literal(302),
            z.literal(307),
            z.literal(308),
          ])
          .optional(),
        authMode: z.enum(["none", "app_oidc", "forward_auth"]).optional(),
        protectMode: z.enum(["all", "include", "exclude"]).optional(),
        pathPatterns: z.array(z.string()).optional(),
        allowedGroupIds: z.array(z.string()).optional(),
        bootstrapOidc: z.boolean().optional(),
        oidcCallbackURLs: z.array(z.string()).optional(),
        oidcClientName: z.string().optional(),
        pocketIdClientId: z.string().optional(),
        rotateClientSecret: z.boolean().optional(),
        sslEnabled: z.boolean().optional(),
        enabled: z.boolean().optional(),
        websockets: z.boolean().optional(),
        forceSsl: z.boolean().optional(),
        hsts: z.boolean().optional(),
        rootRedirect: z.string().optional(),
        customHeaders: z
          .array(
            z.object({
              name: z.string(),
              value: z.string(),
            }),
          )
          .optional(),
        headerDebugEnabled: z.boolean().optional(),
        certMode: certModeSchema.optional(),
        certSubjects: z.array(z.string()).optional(),
        dnsProviderId: z.string().optional(),
        acmeEmail: z.string().email().or(z.literal("")).optional(),
      })
      .parse(req.body ?? {});

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    if (body.authMode === "forward_auth") {
      const diag = await caddy.diagnose();
      if (diag.ok && diag.hasCaddySecurity === false) {
        caddy.close();
        return reply.code(400).send({
          error:
            "caddy-security module not detected. Build Caddy with github.com/greenpau/caddy-security",
        });
      }
    }

    let dnsProvider: Record<string, unknown> | null | undefined;
    let acmeEmail: string | null | undefined;
    if (body.certMode !== undefined) {
      try {
        dnsProvider = resolveDnsProviderConfig(ctx, {
          dnsProviderId: body.dnsProviderId,
          auto: body.dnsProviderId === undefined,
        }).dnsProviderConfig;
      } catch (err) {
        caddy.close();
        return reply.code(400).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }

      acmeEmail =
        body.acmeEmail?.trim() || ctx.settings.getAll().acmeEmail || null;
    }

    try {
      const pocket = createPocketIdFromSettings(ctx.settings);
      return await ctx.sites.updateSite({
        caddy,
        siteId: id,
        input: {
          ...body,
          ...(dnsProvider !== undefined ? { dnsProvider, acmeEmail } : {}),
        },
        pocketId: pocket,
        pocketIdIssuer: ctx.settings.getAll().pocketIdUrl,
        settings: ctx.settings,
        actor: req.sessionUser?.email ?? undefined,
      });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      caddy.close();
    }
  });

  app.delete("/api/sites/:id", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      await ctx.sites.deleteSite({
        caddy,
        siteId: id,
        actor: req.sessionUser?.email ?? undefined,
      });

      return { ok: true };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      caddy.close();
    }
  });

  app.delete("/api/sites", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;
    if (ctx.env.NODE_ENV !== "development") {
      return reply
        .code(403)
        .send({ error: "Delete-all is only available in development" });
    }

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      return await ctx.sites.deleteAllSites({
        caddy,
        actor: req.sessionUser?.email ?? undefined,
      });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      caddy.close();
    }
  });

  app.get("/api/snapshots/latest", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    return reply
      .header("Cache-Control", "no-store")
      .send({ snapshot: ctx.sites.latestSnapshot() });
  });

  app.get("/api/snapshots", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    return ctx.sites.listSnapshots();
  });

  app.post("/api/snapshots/:id/rollback", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const id = Number((req.params as { id: string }).id);
    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      await ctx.sites.rollback({
        caddy,
        snapshotId: id,
        actor: req.sessionUser?.email ?? undefined,
      });

      return { ok: true };
    } finally {
      caddy.close();
    }
  });

  app.post("/api/caddy/config/preview", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const body = z.object({ next: z.unknown() }).parse(req.body);
    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      const before = await caddy.getConfig();
      return summarizeConfigDiff(before, body.next);
    } finally {
      caddy.close();
    }
  });

  app.put("/api/caddy/config", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z.object({ config: z.unknown() }).parse(req.body);
    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      const before = await caddy.getConfig();
      await caddy.loadConfig(body.config);
      ctx.audit.record("config.apply", {}, req.sessionUser?.email ?? undefined);
      return summarizeConfigDiff(before, body.config);
    } finally {
      caddy.close();
    }
  });

  // --- TLS / DNS ---
  app.get("/api/dns/providers", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const caddy = createCaddyFromSettings(ctx.settings);
    let modules: string[] = [];
    if (caddy) {
      try {
        const diag = await caddy.diagnose();
        modules = diag.modules ?? [];
      } finally {
        caddy.close();
      }
    }

    return ctx.dns.listWithStatus(modules).map(publicDnsFields);
  });

  app.get("/api/dns/provider-types", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const caddy = createCaddyFromSettings(ctx.settings);
    let modules: string[] = [];
    if (caddy) {
      try {
        const diag = await caddy.diagnose();
        modules = diag.modules ?? [];
      } finally {
        caddy.close();
      }
    }

    return ctx.dns.listTypes(modules).map(publicDnsFields);
  });

  app.post("/api/dns/providers", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const body = z
      .object({
        kind: z.string().min(1),
        name: z.string().optional(),
        values: z.record(z.string()),
        makeDefault: z.boolean().optional(),
      })
      .parse(req.body ?? {});

    try {
      const created = ctx.dns.create(body);
      const applied = created.isDefault
        ? await applyDnsProvider(ctx, reply, created.id)
        : false;

      if (reply.sent) return;

      ctx.audit.record(
        "dns.provider.save",
        { id: created.id, applied },
        req.sessionUser?.email ?? undefined,
      );

      return { ok: true, id: created.id, applied };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.put("/api/dns/providers/:id", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    const body = z
      .object({
        name: z.string().optional(),
        values: z.record(z.string()),
        makeDefault: z.boolean().optional(),
      })
      .parse(req.body ?? {});

    try {
      const updated = ctx.dns.update(id, {
        name: body.name,
        values: body.values,
      });

      if (body.makeDefault) ctx.dns.setDefault(updated.id);

      const applied =
        body.makeDefault || updated.isDefault
          ? await applyDnsProvider(ctx, reply, updated.id)
          : false;

      if (reply.sent) return;

      ctx.audit.record(
        "dns.provider.save",
        { id: updated.id, applied },
        req.sessionUser?.email ?? undefined,
      );

      return { ok: true, id: updated.id, applied };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/dns/providers/:id/default", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    try {
      ctx.dns.setDefault(id);
      const applied = await applyDnsProvider(ctx, reply, id);
      if (reply.sent) return;

      ctx.audit.record(
        "dns.provider.default",
        { id, applied },
        req.sessionUser?.email ?? undefined,
      );

      return { ok: true, applied };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/dns/providers/:id/apply", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      await ctx.dns.applyToCaddy(caddy, id, {
        acmeEmail: ctx.settings.getAll().acmeEmail,
      });

      ctx.audit.record(
        "dns.provider.apply",
        { id },
        req.sessionUser?.email ?? undefined,
      );

      return { ok: true };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      caddy.close();
    }
  });

  app.delete("/api/dns/providers/:id", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const { id } = req.params as { id: string };
    ctx.dns.delete(id);
    ctx.audit.record(
      "dns.provider.delete",
      { id },
      req.sessionUser?.email ?? undefined,
    );

    return { ok: true };
  });

  // --- Pending / unapplied changes ---
  app.get("/api/pending", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const items = ctx.dns.listUnapplied();
    return { count: items.length, items };
  });

  app.post("/api/pending/apply", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) return reply.code(400).send({ error: "Caddy not configured" });

    try {
      const result = await ctx.dns.applyPending(caddy, {
        acmeEmail: ctx.settings.getAll().acmeEmail,
      });

      ctx.audit.record(
        "pending.apply",
        result,
        req.sessionUser?.email ?? undefined,
      );

      return { ok: true, ...result };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      caddy.close();
    }
  });

  app.post("/api/pending/discard", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    const result = ctx.dns.discardUnapplied();
    ctx.audit.record(
      "pending.discard",
      result,
      req.sessionUser?.email ?? undefined,
    );

    return { ok: true, ...result };
  });

  app.get("/api/certs", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const caddy = createCaddyFromSettings(ctx.settings);
    try {
      const live = caddy ? await caddy.getConfig().catch(() => null) : null;
      const snapshot = live ? null : ctx.sites.latestSnapshot();
      const config = live ?? snapshot?.config;
      const hosts = live
        ? listSiteSummaries(live).flatMap((s) => s.hosts)
        : ctx.sites
            .listMeta()
            .filter((site) => site.sslEnabled && site.enabled)
            .map((site) => site.hostname);

      const served = await inspectConfiguredHosts(
        [...new Set(hosts)].slice(0, 20),
      );

      return {
        offline: !live,
        snapshotAt: snapshot?.createdAt ?? null,
        note: "Served certificates are discovered via TLS handshake. This is not a complete inventory of Caddy internal storage.",
        automation: config ? readTlsAutomation(config) : null,
        served,
      };
    } finally {
      caddy?.close();
    }
  });

  /** Cert mode choices for a hostname from live TLS automation policies. */
  app.get("/api/certs/options", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    const q = z
      .object({ hostname: z.string().optional() })
      .parse(req.query ?? {});

    const hostname = (q.hostname ?? "").trim().toLowerCase();
    const hasDnsProvider = ctx.dns.listWithStatus([]).some((p) => p.configured);

    const caddy = createCaddyFromSettings(ctx.settings);
    if (!caddy) {
      return {
        hostname,
        hasDnsProvider,
        options: listTlsCertOptions({}, hostname, { hasDnsProvider }),
      };
    }

    try {
      const config = await caddy.getConfig();
      return {
        hostname,
        hasDnsProvider,
        options: listTlsCertOptions(
          config as Record<string, unknown>,
          hostname,
          {
            hasDnsProvider,
          },
        ),
      };
    } finally {
      caddy.close();
    }
  });

  // --- Audit / backup ---
  app.get("/api/audit", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    return ctx.audit.list(100);
  });

  app.post("/api/backup", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    app.requireCsrf(req, reply);
    if (reply.sent) return;

    // Access sqlite via settings db is awkward — use data dir listing after backup from index.
    // We'll accept APP_DATA_DIR path and use better-sqlite3 backup through a new connection.
    const Database = (await import("better-sqlite3")).default;
    const dbPath = path.join(ctx.env.APP_DATA_DIR, "pocket-caddy.db");
    const sqlite = new Database(dbPath);
    try {
      const result = await backupDatabase(sqlite, ctx.env.APP_DATA_DIR);
      ctx.audit.record("db.backup", { size: result.size });
      return { ok: true, file: path.basename(result.path), size: result.size };
    } finally {
      sqlite.close();
    }
  });

  app.get("/api/backups", async (req, reply) => {
    await app.requireSession(req, reply);
    if (reply.sent) return;

    return listBackups(ctx.env.APP_DATA_DIR).map((b) => ({
      name: b.name,
      size: b.size,
      mtime: b.mtime,
    }));
  });

  // SPA fallback handled in index after static
  void fs;
}

function extractUpstreamDial(
  config: Record<string, unknown>,
  siteId: string,
  hostname: string,
): string | null {
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const http = (apps.http ?? {}) as {
    servers?: Record<string, { routes?: unknown[] }>;
  };

  for (const server of Object.values(http.servers ?? {})) {
    for (const r of server.routes ?? []) {
      if (!r || typeof r !== "object") continue;

      const route = r as {
        "@id"?: string;
        match?: Array<{ host?: string[] }>;
        handle?: Array<{
          handler?: string;
          upstreams?: Array<{ dial?: string }>;
          handle?: unknown[];
          routes?: Array<{
            handle?: Array<{
              handler?: string;
              upstreams?: Array<{ dial?: string }>;
            }>;
          }>;
        }>;
      };

      const idMatch = route["@id"] === siteId;
      const hostMatch = (route.match ?? []).some((m) =>
        m.host?.includes(hostname),
      );

      if (!idMatch && !hostMatch) continue;

      const dial = findDialInHandlers(route.handle ?? []);
      if (dial) return dial;
    }
  }

  return null;
}

function findDialInHandlers(handlers: unknown[]): string | null {
  for (const h of handlers) {
    if (!h || typeof h !== "object") continue;

    const obj = h as {
      handler?: string;
      upstreams?: Array<{ dial?: string }>;
      handle?: unknown[];
      routes?: Array<{ handle?: unknown[] }>;
    };

    if (obj.handler === "reverse_proxy" && obj.upstreams?.[0]?.dial) {
      return obj.upstreams[0].dial;
    }

    if (Array.isArray(obj.handle)) {
      const nested = findDialInHandlers(obj.handle);
      if (nested) return nested;
    }

    if (Array.isArray(obj.routes)) {
      for (const r of obj.routes) {
        const nested = findDialInHandlers(r.handle ?? []);
        if (nested) return nested;
      }
    }
  }

  return null;
}
