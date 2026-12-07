import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppContext } from "../app/context.js";
import { userInAllowedGroup } from "../auth/oidc.js";
import type { SessionUser } from "../auth/session.js";
import { assertSetupAccess, parseCidrList } from "../auth/setup.js";

declare module "fastify" {
  interface FastifyRequest {
    sessionUser?: SessionUser | null;
    requireCsrf?: () => void;
  }
}

export async function registerAuthHooks(app: FastifyInstance, ctx: AppContext) {
  app.decorateRequest("sessionUser", null);

  app.addHook("onRequest", async (req) => {
    const sid = req.cookies?.pc_session;
    req.sessionUser = sid ? ctx.sessions.get(sid) : null;
  });

  app.decorate(
    "requireSession",
    async (req: FastifyRequest, reply: FastifyReply) => {
      const settings = ctx.settings.getAll();
      if (!settings.authEnabled) {
        // Setup / anonymous mode
        const access = assertSetupAccess({
          remoteIp: req.ip,
          allowedCidrs: parseCidrList(ctx.env.SETUP_ALLOWED_CIDRS),
          setupSecret: ctx.env.SETUP_SECRET,
          providedSecret:
            (req.headers["x-setup-secret"] as string | undefined) ||
            (req.cookies?.pc_setup as string | undefined),
        });

        if (!access.ok) {
          return reply.code(403).send({ error: access.error });
        }

        return;
      }

      if (!settings.authVerified) {
        return reply.code(503).send({
          error: "Authentication is enabled but OIDC is not verified",
        });
      }

      if (!req.sessionUser) {
        return reply.code(401).send({ error: "Unauthorized" });
      }

      if (
        settings.authGroup &&
        !userInAllowedGroup(req.sessionUser.groups, settings.authGroup)
      ) {
        return reply.code(403).send({ error: "Not in allowed group" });
      }
    },
  );

  app.decorate("requireCsrf", (req: FastifyRequest, reply: FastifyReply) => {
    const settings = ctx.settings.getAll();
    if (!settings.authEnabled) return;
    if (!req.sessionUser) return;
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;

    const token =
      (req.headers["x-csrf-token"] as string | undefined) ||
      (req.body as { csrfToken?: string } | undefined)?.csrfToken;

    if (!token || token !== req.sessionUser.csrfToken) {
      reply.code(403).send({ error: "CSRF validation failed" });
      throw new Error("CSRF");
    }
  });
}

declare module "fastify" {
  interface FastifyInstance {
    requireSession: (
      req: FastifyRequest,
      reply: FastifyReply,
    ) => Promise<void | FastifyReply>;
    requireCsrf: (req: FastifyRequest, reply: FastifyReply) => void;
  }
}
