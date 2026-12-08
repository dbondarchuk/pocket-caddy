import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type {
  PocketIdGroup,
  PocketIdOidcClient,
  StoredClient,
} from "./types.js";

export const DEFAULT_GROUPS: PocketIdGroup[] = [
  { id: "grp-admins", name: "admins", friendlyName: "Admins", userCount: 1 },
  { id: "grp-users", name: "users", friendlyName: "Users", userCount: 3 },
];

export type PocketIdStore = {
  dbPath: string;
  listGroups: () => PocketIdGroup[];
  listClients: () => StoredClient[];
  getClient: (id: string) => StoredClient | undefined;
  upsertClient: (client: StoredClient) => void;
  close: () => void;
};

export function openPocketIdStore(opts: {
  dbPath: string;
  groups?: PocketIdGroup[];
  clients?: PocketIdOidcClient[];
}): PocketIdStore {
  const dbPath = opts.dbPath;
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      friendly_name TEXT,
      user_count INTEGER
    );

    CREATE TABLE IF NOT EXISTS oidc_clients (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      callback_urls TEXT NOT NULL,
      launch_url TEXT,
      is_public INTEGER NOT NULL DEFAULT 0,
      pkce_enabled INTEGER NOT NULL DEFAULT 0,
      skip_consent INTEGER NOT NULL DEFAULT 1,
      has_logo INTEGER NOT NULL DEFAULT 0,
      has_dark_logo INTEGER NOT NULL DEFAULT 0,
      is_group_restricted INTEGER NOT NULL DEFAULT 0,
      disabled INTEGER NOT NULL DEFAULT 0,
      allowed_user_group_ids TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS oidc_secrets (
      id TEXT PRIMARY KEY NOT NULL,
      client_id TEXT NOT NULL,
      secret TEXT NOT NULL,
      prefix TEXT NOT NULL,
      FOREIGN KEY (client_id) REFERENCES oidc_clients(id) ON DELETE CASCADE
    );
  `);

  const groupCount = (
    db.prepare("SELECT COUNT(*) AS n FROM groups").get() as { n: number }
  ).n;

  if (groupCount === 0) {
    const insertGroup = db.prepare(
      `INSERT INTO groups (id, name, friendly_name, user_count)
       VALUES (@id, @name, @friendlyName, @userCount)`,
    );

    const seed = db.transaction((groups: PocketIdGroup[]) => {
      for (const g of groups) {
        insertGroup.run({
          id: g.id,
          name: g.name,
          friendlyName: g.friendlyName ?? null,
          userCount: g.userCount ?? null,
        });
      }
    });

    seed(opts.groups ?? DEFAULT_GROUPS);
  }

  const clientCount = (
    db.prepare("SELECT COUNT(*) AS n FROM oidc_clients").get() as { n: number }
  ).n;

  if (clientCount === 0 && opts.clients?.length) {
    for (const c of opts.clients) {
      upsertClientRow(db, {
        ...c,
        allowedUserGroupIds: [],
        secrets: [],
      });
    }
  }

  return {
    dbPath,
    listGroups: () => {
      const rows = db
        .prepare(
          `SELECT id, name, friendly_name AS friendlyName, user_count AS userCount
           FROM groups ORDER BY name ASC`,
        )
        .all() as Array<{
        id: string;
        name: string;
        friendlyName: string | null;
        userCount: number | null;
      }>;

      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        ...(r.friendlyName ? { friendlyName: r.friendlyName } : {}),
        ...(r.userCount != null ? { userCount: r.userCount } : {}),
      }));
    },
    listClients: () => {
      const rows = db
        .prepare("SELECT id FROM oidc_clients ORDER BY name ASC")
        .all() as Array<{ id: string }>;

      return rows
        .map((r) => loadClient(db, r.id))
        .filter((c): c is StoredClient => Boolean(c));
    },
    getClient: (id) => loadClient(db, id),
    upsertClient: (client) => upsertClientRow(db, client),
    close: () => {
      db.close();
    },
  };
}

function loadClient(
  db: Database.Database,
  id: string,
): StoredClient | undefined {
  const row = db
    .prepare(
      `SELECT id, name, callback_urls, launch_url, is_public, pkce_enabled,
              skip_consent, has_logo, has_dark_logo, is_group_restricted,
              disabled, allowed_user_group_ids
       FROM oidc_clients WHERE id = ?`,
    )
    .get(id) as
    | {
        id: string;
        name: string;
        callback_urls: string;
        launch_url: string | null;
        is_public: number;
        pkce_enabled: number;
        skip_consent: number;
        has_logo: number;
        has_dark_logo: number;
        is_group_restricted: number;
        disabled: number;
        allowed_user_group_ids: string;
      }
    | undefined;

  if (!row) return undefined;

  const secrets = db
    .prepare(
      `SELECT id, secret, prefix FROM oidc_secrets WHERE client_id = ? ORDER BY id`,
    )
    .all(id) as Array<{ id: string; secret: string; prefix: string }>;

  return {
    id: row.id,
    name: row.name,
    callbackURLs: JSON.parse(row.callback_urls) as string[],
    launchURL: row.launch_url,
    isPublic: Boolean(row.is_public),
    pkceEnabled: Boolean(row.pkce_enabled),
    skipConsent: Boolean(row.skip_consent),
    hasLogo: Boolean(row.has_logo),
    hasDarkLogo: Boolean(row.has_dark_logo),
    isGroupRestricted: Boolean(row.is_group_restricted),
    disabled: Boolean(row.disabled),
    allowedUserGroupIds: JSON.parse(row.allowed_user_group_ids) as string[],
    secrets,
  };
}

function upsertClientRow(db: Database.Database, client: StoredClient): void {
  const tx = db.transaction((c: StoredClient) => {
    db.prepare(
      `INSERT INTO oidc_clients (
         id, name, callback_urls, launch_url, is_public, pkce_enabled,
         skip_consent, has_logo, has_dark_logo, is_group_restricted,
         disabled, allowed_user_group_ids
       ) VALUES (
         @id, @name, @callbackUrls, @launchUrl, @isPublic, @pkceEnabled,
         @skipConsent, @hasLogo, @hasDarkLogo, @isGroupRestricted,
         @disabled, @allowedUserGroupIds
       )
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         callback_urls = excluded.callback_urls,
         launch_url = excluded.launch_url,
         is_public = excluded.is_public,
         pkce_enabled = excluded.pkce_enabled,
         skip_consent = excluded.skip_consent,
         has_logo = excluded.has_logo,
         has_dark_logo = excluded.has_dark_logo,
         is_group_restricted = excluded.is_group_restricted,
         disabled = excluded.disabled,
         allowed_user_group_ids = excluded.allowed_user_group_ids`,
    ).run({
      id: c.id,
      name: c.name,
      callbackUrls: JSON.stringify(c.callbackURLs ?? []),
      launchUrl: c.launchURL ?? null,
      isPublic: c.isPublic ? 1 : 0,
      pkceEnabled: c.pkceEnabled ? 1 : 0,
      skipConsent: c.skipConsent === false ? 0 : 1,
      hasLogo: c.hasLogo ? 1 : 0,
      hasDarkLogo: c.hasDarkLogo ? 1 : 0,
      isGroupRestricted: c.isGroupRestricted ? 1 : 0,
      disabled: c.disabled ? 1 : 0,
      allowedUserGroupIds: JSON.stringify(c.allowedUserGroupIds ?? []),
    });

    db.prepare("DELETE FROM oidc_secrets WHERE client_id = ?").run(c.id);
    const insertSecret = db.prepare(
      `INSERT INTO oidc_secrets (id, client_id, secret, prefix)
       VALUES (@id, @clientId, @secret, @prefix)`,
    );

    for (const s of c.secrets) {
      insertSecret.run({
        id: s.id,
        clientId: c.id,
        secret: s.secret,
        prefix: s.prefix,
      });
    }
  });

  tx(client);
}
