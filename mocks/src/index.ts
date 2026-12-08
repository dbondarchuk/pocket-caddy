export {
  startCaddyMockServer,
  type CaddyMockOptions,
  type CaddyMockServer,
} from "./caddy/server.js";

export {
  DEFAULT_CADDY_CONFIG,
  openCaddyStore,
  type CaddyStore,
} from "./caddy/store.js";

export {
  CADDY_DB_PATH,
  MOCKS_DATA_DIR,
  MOCKS_PACKAGE_ROOT,
  MOCKS_TLS_DIR,
  POCKETID_DB_PATH,
} from "./paths.js";

export {
  startPocketIdMockServer,
  type PocketIdMockOptions,
  type PocketIdMockServer,
} from "./pocketid/server.js";

export {
  DEFAULT_GROUPS,
  openPocketIdStore,
  type PocketIdStore,
} from "./pocketid/store.js";

export type {
  PocketIdGroup,
  PocketIdLogoPreset,
  PocketIdOidcClient,
  StoredClient,
} from "./pocketid/types.js";

export { ensureMockTlsMaterial, type MockTlsMaterial } from "./tls.js";
