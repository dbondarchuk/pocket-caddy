import { readStoredLocale, setAppLocale } from "@/i18n";
import { isLocaleCode } from "@/i18n/locales";
import { api, setCsrfToken } from "@/lib/api";
import { applyTheme, getStoredTheme } from "@/lib/theme";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

type Me = {
  authEnabled: boolean;
  authVerified: boolean;
  user: {
    sub: string;
    email: string | null;
    name: string | null;
    groups: string[];
    csrfToken: string;
    locale?: string | null;
  } | null;
};

type SetupInfo = {
  onboardingComplete: boolean;
  step: string;
  status: string;
};

type AuthCtx = {
  me: Me | null;
  setup: SetupInfo | null;
  loading: boolean;
  refresh: () => Promise<void>;
  markSetupComplete: () => void;
};

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [setup, setSetup] = useState<SetupInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const data = await api<Me>("/api/auth/me");
    setMe(data);
    setCsrfToken(data.user?.csrfToken ?? null);

    // Prefer DB locale when signed in; otherwise keep / seed from localStorage.
    if (data.authEnabled && data.user) {
      const remote = data.user.locale;
      if (remote && isLocaleCode(remote)) {
        setAppLocale(remote);
      } else {
        const local = readStoredLocale();
        if (local) {
          try {
            await api<{ locale: string }>("/api/auth/prefs", {
              method: "PATCH",
              json: { locale: local },
            });
          } catch {
            // ignore seed failure
          }
        }
      }
    }

    try {
      const [settings, onboarding] = await Promise.all([
        api<{ onboardingComplete: boolean }>("/api/settings"),
        api<{ step: string; status: string }>("/api/onboarding"),
      ]);

      setSetup({
        onboardingComplete:
          settings.onboardingComplete || onboarding.status === "completed",
        step: onboarding.step,
        status: onboarding.status,
      });
    } catch {
      // During first boot / restricted network, assume setup needed.
      setSetup({
        onboardingComplete: false,
        step: "welcome",
        status: "in_progress",
      });
    }
  }, []);

  const markSetupComplete = useCallback(() => {
    setSetup((prev) =>
      prev
        ? {
            ...prev,
            onboardingComplete: true,
            step: "complete",
            status: "completed",
          }
        : {
            onboardingComplete: true,
            step: "complete",
            status: "completed",
          },
    );
  }, []);

  useEffect(() => {
    applyTheme(getStoredTheme());
    refresh()
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, [refresh]);

  return (
    <Ctx.Provider value={{ me, setup, loading, refresh, markSetupComplete }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside provider");

  return ctx;
}
