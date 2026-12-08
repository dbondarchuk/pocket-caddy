import { eq } from "drizzle-orm";
import type { AppDb } from "../db/client.js";
import { userPrefs } from "../db/schema.js";

export const SUPPORTED_LOCALES = ["en", "uk"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export function isSupportedLocale(value: string): value is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export class UserPrefsService {
  constructor(private db: AppDb) {}

  getLocale(userSub: string): SupportedLocale | null {
    const row = this.db
      .select()
      .from(userPrefs)
      .where(eq(userPrefs.userSub, userSub))
      .get();

    if (!row?.locale) return null;

    return isSupportedLocale(row.locale) ? row.locale : null;
  }

  setLocale(userSub: string, locale: SupportedLocale): SupportedLocale {
    this.db
      .insert(userPrefs)
      .values({
        userSub,
        locale,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPrefs.userSub,
        set: { locale, updatedAt: new Date() },
      })
      .run();

    return locale;
  }
}
