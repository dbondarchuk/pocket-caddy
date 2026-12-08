export const SUPPORTED_LOCALES = [
  { code: "en", label: "English", nativeLabel: "English" },
  { code: "uk", label: "Ukrainian", nativeLabel: "Українська" },
] as const;

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]["code"];

export const DEFAULT_LOCALE: LocaleCode = "en";
export const LOCALE_STORAGE_KEY = "pocket-caddy.locale";

export function isLocaleCode(value: string): value is LocaleCode {
  return SUPPORTED_LOCALES.some((l) => l.code === value);
}
