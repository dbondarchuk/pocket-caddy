import { setAppLocale } from "@/i18n";
import { SUPPORTED_LOCALES, type LocaleCode } from "@/i18n/locales";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/state/auth";
import { useTranslation } from "react-i18next";
import { Select } from "./ui";

/**
 * Compact language picker. Always writes localStorage; when signed in,
 * also persists to SQLite via /api/auth/prefs.
 */
export function LanguageSelect({
  className,
  compact,
}: {
  className?: string;
  /** Hide the field label (e.g. header toolbars). */
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { me } = useAuth();
  const raw = (i18n.resolvedLanguage || i18n.language || "en").split("-")[0];
  const value: LocaleCode = SUPPORTED_LOCALES.some((l) => l.code === raw)
    ? (raw as LocaleCode)
    : "en";

  async function onChange(next: LocaleCode) {
    setAppLocale(next);
    if (me?.authEnabled && me.user) {
      try {
        await api<{ locale: string }>("/api/auth/prefs", {
          method: "PATCH",
          json: { locale: next },
        });
      } catch {
        // Keep local choice even if remote save fails.
      }
    }
  }

  const select = (
    <Select
      aria-label={t("language.label")}
      className={cn(compact && "h-9 w-auto min-w-[8.5rem]", className)}
      value={value}
      onChange={(e) => void onChange(e.target.value as LocaleCode)}
    >
      {SUPPORTED_LOCALES.map((l) => (
        <option key={l.code} value={l.code}>
          {l.nativeLabel}
        </option>
      ))}
    </Select>
  );

  if (compact) return select;

  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-muted-foreground">{t("language.label")}</span>
      {select}
    </label>
  );
}
