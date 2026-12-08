import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import {
  DEFAULT_LOCALE,
  isLocaleCode,
  LOCALE_STORAGE_KEY,
  type LocaleCode,
} from "./locales";
import en from "./locales/en.json";
import uk from "./locales/uk.json";

export function readStoredLocale(): LocaleCode | null {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored && isLocaleCode(stored)) return stored;
  } catch {
    // ignore
  }

  return null;
}

function detectInitialLocale(): LocaleCode {
  return (
    readStoredLocale() ??
    (typeof navigator !== "undefined" &&
    navigator.language.toLowerCase().startsWith("uk")
      ? "uk"
      : DEFAULT_LOCALE)
  );
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    uk: { translation: uk },
  },
  lng: detectInitialLocale(),
  fallbackLng: DEFAULT_LOCALE,
  interpolation: { escapeValue: false },
  returnNull: false,
  returnEmptyString: false,
});

/** Apply locale locally (localStorage + i18next). Remote sync is separate. */
export function setAppLocale(code: LocaleCode) {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, code);
  } catch {
    // ignore
  }

  if (i18n.language !== code) {
    void i18n.changeLanguage(code);
  }

  if (typeof document !== "undefined") {
    document.documentElement.lang = code;
  }
}

if (typeof document !== "undefined") {
  document.documentElement.lang = i18n.language;
}

export default i18n;
