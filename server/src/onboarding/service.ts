import { desc, eq } from "drizzle-orm";
import type { AppDb } from "../db/client.js";
import { onboarding } from "../db/schema.js";

export type OnboardingStep =
  "welcome" | "caddy" | "pocketid" | "auth" | "complete";

export type OnboardingState = {
  step: OnboardingStep;
  status: "in_progress" | "completed";
  data: Record<string, unknown>;
  updatedAt: Date;
};

export class OnboardingService {
  constructor(private db: AppDb) {}

  get(): OnboardingState {
    const row = this.db
      .select()
      .from(onboarding)
      .orderBy(desc(onboarding.id))
      .limit(1)
      .get();

    if (!row) {
      this.db
        .insert(onboarding)
        .values({
          step: "welcome",
          status: "in_progress",
          dataJson: "{}",
          updatedAt: new Date(),
        })
        .run();

      return {
        step: "welcome",
        status: "in_progress",
        data: {},
        updatedAt: new Date(),
      };
    }

    return {
      step: row.step as OnboardingStep,
      status: row.status as "in_progress" | "completed",
      data: JSON.parse(row.dataJson || "{}"),
      updatedAt: row.updatedAt,
    };
  }

  update(partial: {
    step?: OnboardingStep;
    status?: "in_progress" | "completed";
    data?: Record<string, unknown>;
  }): OnboardingState {
    const current = this.get();
    const nextData = { ...current.data, ...(partial.data ?? {}) };
    const step = partial.step ?? current.step;
    const status = partial.status ?? current.status;

    const row = this.db
      .select()
      .from(onboarding)
      .orderBy(desc(onboarding.id))
      .limit(1)
      .get();

    if (row) {
      this.db
        .update(onboarding)
        .set({
          step,
          status,
          dataJson: JSON.stringify(nextData),
          updatedAt: new Date(),
        })
        .where(eq(onboarding.id, row.id))
        .run();
    } else {
      this.db
        .insert(onboarding)
        .values({
          step,
          status,
          dataJson: JSON.stringify(nextData),
          updatedAt: new Date(),
        })
        .run();
    }

    return this.get();
  }
}
