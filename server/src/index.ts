import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppContext } from "./app/context.js";
import { AuditService } from "./audit/log.js";
import { SessionService } from "./auth/session.js";
import { UserPrefsService } from "./auth/userPrefs.js";
import { loadEnv, parseListenAddr } from "./config/env.js";
import { SettingsStore } from "./config/settings.js";
import { createDb } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { DnsService } from "./dns/service.js";
import { registerAuthHooks } from "./http/plugins.js";
import { registerRoutes } from "./http/routes.js";
import { OnboardingService } from "./onboarding/service.js";
import { SitesService } from "./sites/service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const env = loadEnv();
  const { db, sqlite } = createDb(env.APP_DATA_DIR);
  runMigrations(sqlite);

  const settings = new SettingsStore(db, env.POCKET_CADDY_SECRET_KEY, env);
  settings.seedFromEnv();

  const audit = new AuditService(db);
  const onboarding = new OnboardingService(db);
  const sessions = new SessionService(db);
  const userPrefs = new UserPrefsService(db);
  const sites = new SitesService(db, audit);
  const dns = new DnsService(
    db,
    env.POCKET_CADDY_SECRET_KEY,
    () => settings.getAll().dnsAppliedProviderId || "",
    (id) => settings.patch({ dnsAppliedProviderId: id }),
  );

  const ctx: AppContext = {
    env,
    db,
    settings,
    audit,
    onboarding,
    sessions,
    userPrefs,
    sites,
    dns,
  };

  // Fail closed if auth enabled but OIDC not verified
  const s = settings.getAll();
  if (s.authEnabled && !s.authVerified) {
    console.error(
      "Authentication is enabled but OIDC is not verified. Refusing to start normal operation until OIDC is verified or auth is disabled in settings.",
    );
    // Still start so recovery UI can run in setup... but block non-auth routes via middleware.
  }

  const app = Fastify({
    logger: env.NODE_ENV !== "test",
    trustProxy: true,
  });

  await app.register(fastifyCookie);

  await registerAuthHooks(app, ctx);
  await registerRoutes(app, ctx);

  const isDev = env.NODE_ENV === "development";
  const viteDevUrl = process.env.VITE_DEV_URL || "http://localhost:5173";

  if (isDev) {
    // Avoid serving stale web/dist during local UI work — use Vite instead.
    app.get("/", async (_req, reply) => reply.redirect(`${viteDevUrl}/`));

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) {
        return reply.code(404).send({ error: "Not found" });
      }

      return reply.redirect(`${viteDevUrl}${req.url}`);
    });
  } else {
    const webDistCandidates = [
      path.resolve(__dirname, "../../web/dist"),
      path.resolve(process.cwd(), "web/dist"),
      path.resolve(process.cwd(), "../web/dist"),
    ];

    const webDist = webDistCandidates.find((p) => fs.existsSync(p));

    if (webDist) {
      await app.register(fastifyStatic, {
        root: webDist,
        prefix: "/",
        wildcard: false,
      });

      app.setNotFoundHandler((req, reply) => {
        if (req.url.startsWith("/api/")) {
          return reply.code(404).send({ error: "Not found" });
        }

        return reply.sendFile("index.html");
      });
    } else {
      app.get("/", async () => ({
        name: "Pocket-Caddy",
        message:
          "API is running. Build the web UI (npm run build -w web) for the SPA.",
      }));
    }
  }

  const { host, port } = parseListenAddr(env.APP_ADDR);

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down`);
    try {
      await app.close();
      sqlite.close();
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host, port });
  app.log.info(`Pocket-Caddy API listening on http://${host}:${port}`);
  if (isDev) {
    app.log.info(
      `UI hot-reload: open ${viteDevUrl} (not :${port}) — :${port} only serves /api in development`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
