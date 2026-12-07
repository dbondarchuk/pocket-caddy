import { eq, lt } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import type { AppDb } from "../db/client.js";
import { sessions } from "../db/schema.js";

export type SessionUser = {
  id: string;
  userSub: string;
  email: string | null;
  name: string | null;
  groups: string[];
  csrfToken: string;
  expiresAt: Date;
};

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12h

export class SessionService {
  constructor(private db: AppDb) {}

  create(user: {
    userSub: string;
    email?: string | null;
    name?: string | null;
    groups?: string[];
  }): SessionUser {
    this.cleanup();
    const id = randomBytes(32).toString("hex");
    const csrfToken = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    this.db
      .insert(sessions)
      .values({
        id,
        userSub: user.userSub,
        email: user.email ?? null,
        name: user.name ?? null,
        groupsJson: JSON.stringify(user.groups ?? []),
        csrfToken,
        expiresAt,
        createdAt: new Date(),
      })
      .run();

    return {
      id,
      userSub: user.userSub,
      email: user.email ?? null,
      name: user.name ?? null,
      groups: user.groups ?? [],
      csrfToken,
      expiresAt,
    };
  }

  get(id: string): SessionUser | null {
    const row = this.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id))
      .get();

    if (!row) return null;

    if (row.expiresAt.getTime() < Date.now()) {
      this.destroy(id);
      return null;
    }

    return {
      id: row.id,
      userSub: row.userSub,
      email: row.email,
      name: row.name,
      groups: JSON.parse(row.groupsJson || "[]"),
      csrfToken: row.csrfToken,
      expiresAt: row.expiresAt,
    };
  }

  destroy(id: string): void {
    this.db.delete(sessions).where(eq(sessions.id, id)).run();
  }

  cleanup(): void {
    this.db.delete(sessions).where(lt(sessions.expiresAt, new Date())).run();
  }
}
