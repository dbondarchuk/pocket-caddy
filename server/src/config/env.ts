import { z } from "zod";

const boolFromEnv = z.union([z.boolean(), z.string()]).transform((v) => {
  if (typeof v === "boolean") return v;

  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
});

export const envSchema = z.object({
  APP_ADDR: z.string().default(":8080"),
  APP_DATA_DIR: z.string().default("./data"),
  TZ: z.string().default("UTC"),
  POCKET_CADDY_SECRET_KEY: z
    .string()
    .min(16)
    .default("dev-only-change-me-please"),
  POCKET_CADDY_DOMAIN: z.string().default("http://localhost:8080"),

  CADDY_ADMIN_URL: z.string().optional().default(""),
  CADDY_CLIENT_CERT: z.string().optional().default(""),
  CADDY_CLIENT_KEY: z.string().optional().default(""),
  CADDY_CA_CERT: z.string().optional().default(""),

  POCKET_ID_URL: z.string().optional().default(""),
  POCKET_ID_API_KEY: z.string().optional().default(""),

  POCKET_CADDY_AUTH_ENABLED: boolFromEnv.default(false),
  POCKET_CADDY_AUTH_GROUP: z.string().optional().default(""),

  /** Let’s Encrypt / ACME account contact email (seed only) */
  ACME_EMAIL: z.string().optional().default(""),

  SETUP_ALLOWED_CIDRS: z.string().optional().default(""),
  SETUP_SECRET: z.string().optional().default(""),

  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");

    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return parsed.data;
}

export function parseListenAddr(addr: string): { host: string; port: number } {
  const normalized = addr.startsWith(":") ? `0.0.0.0${addr}` : addr;
  const url = new URL(
    normalized.includes("://") ? normalized : `http://${normalized}`,
  );

  return {
    host: url.hostname || "0.0.0.0",
    port: Number(url.port || 8080),
  };
}
