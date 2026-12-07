import { desc } from "drizzle-orm";
import type { AppDb } from "../db/client.js";
import { auditLog } from "../db/schema.js";

export class AuditService {
  constructor(private db: AppDb) {}

  record(action: string, detail: Record<string, unknown> = {}, actor?: string) {
    // Never put secrets into detail — callers must sanitize.
    this.db
      .insert(auditLog)
      .values({
        action,
        actor: actor ?? null,
        detailJson: JSON.stringify(detail),
        createdAt: new Date(),
      })
      .run();
  }

  list(limit = 50) {
    return this.db
      .select()
      .from(auditLog)
      .orderBy(desc(auditLog.createdAt))
      .limit(limit)
      .all()
      .map((r) => ({
        id: r.id,
        action: r.action,
        actor: r.actor,
        detail: JSON.parse(r.detailJson || "{}"),
        createdAt: r.createdAt,
      }));
  }
}
