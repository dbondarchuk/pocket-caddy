import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "../migrations",
  dialect: "sqlite",
  dbCredentials: {
    url: process.env.APP_DATA_DIR
      ? `${process.env.APP_DATA_DIR}/pocket-caddy.db`
      : "./data/pocket-caddy.db",
  },
});
