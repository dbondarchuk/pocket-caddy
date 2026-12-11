import { LanguageSelect } from "@/components/LanguageSelect";
import { Layout } from "@/components/Layout";
import { SetupShell } from "@/components/SetupShell";
import { Toaster } from "@/components/Toaster";
import { Button } from "@/components/ui";
import { CertsPage } from "@/pages/Certs";
import { ConfigPage } from "@/pages/Config";
import { DashboardPage } from "@/pages/Dashboard";
import { DnsPage } from "@/pages/Dns";
import { OnboardingPage } from "@/pages/Onboarding";
import { SettingsPage } from "@/pages/Settings";
import { SiteCreatePage } from "@/pages/SiteCreate";
import { SiteEditPage } from "@/pages/SiteEdit";
import { SitesPage } from "@/pages/Sites";
import { SitesImportPage } from "@/pages/SitesImport";
import { AuthProvider, useAuth } from "@/state/auth";
import { PendingProvider } from "@/state/pending";
import { KeyRound, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

function LoginScreen() {
  const { t } = useTranslation();

  return (
    <div className="backdrop relative isolate flex min-h-screen flex-col items-center justify-center gap-5 px-4">
      <img
        src="/backdrop.avif"
        alt=""
        className="backdrop-photo pointer-events-none fixed inset-0 -z-10 hidden size-full object-cover md:block"
      />
      <div className="glass animate-scale w-full max-w-md rounded-2xl border border-border p-8 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
          <KeyRound className="size-5" />
        </div>
        <h1 className="font-display text-[28px] leading-9 font-normal tracking-[-0.015em]">
          {t("login.title")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("login.subtitle")}
        </p>
        <Button
          className="mt-6 w-full"
          size="lg"
          onClick={() => (window.location.href = "/api/auth/login")}
        >
          {t("login.cta")}
        </Button>
        <div className="mx-auto mt-5 max-w-44">
          <LanguageSelect compact />
        </div>
      </div>
    </div>
  );
}

function Guard({ children }: { children: React.ReactNode }) {
  const { me, setup, loading } = useAuth();

  if (loading) {
    return (
      <div className="backdrop relative isolate flex min-h-screen items-center justify-center text-muted-foreground">
        <img
          src="/backdrop.avif"
          alt=""
          className="backdrop-photo pointer-events-none fixed inset-0 -z-10 hidden size-full object-cover md:block"
        />
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (me?.authEnabled && !me.user) {
    return <LoginScreen />;
  }

  // Fresh install: wizard only — no dashboard chrome.
  if (setup && !setup.onboardingComplete) {
    return (
      <SetupShell>
        <OnboardingPage />
      </SetupShell>
    );
  }

  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <Toaster />
      <BrowserRouter>
        <Guard>
          <PendingProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<DashboardPage />} />
                <Route
                  path="onboarding"
                  element={<Navigate to="/" replace />}
                />
                <Route path="sites" element={<SitesPage />} />
                <Route path="sites/new" element={<SiteCreatePage />} />
                <Route path="sites/import" element={<SitesImportPage />} />
                <Route path="sites/:id" element={<SiteEditPage />} />
                <Route path="certs" element={<CertsPage />} />
                <Route path="dns" element={<DnsPage />} />
                <Route path="config" element={<ConfigPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </PendingProvider>
        </Guard>
      </BrowserRouter>
    </AuthProvider>
  );
}
