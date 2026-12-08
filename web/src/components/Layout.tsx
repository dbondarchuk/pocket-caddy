import { cn } from "@/lib/cn";
import { getStoredTheme, toggleTheme, type ThemeMode } from "@/lib/theme";
import { useAuth } from "@/state/auth";
import {
  FileKey2,
  Globe2,
  LayoutDashboard,
  LogOut,
  Moon,
  Settings2,
  Shield,
  Sun,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet } from "react-router-dom";
import { BrandMark } from "./BrandMark";
import { LanguageSelect } from "./LanguageSelect";
import { UnappliedBar } from "./UnappliedBar";
import { Button } from "./ui";

const nav: Array<{
  to: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}> = [
  { to: "/", labelKey: "nav.dashboard", icon: LayoutDashboard, end: true },
  { to: "/sites", labelKey: "nav.sites", icon: Globe2 },
  { to: "/certs", labelKey: "nav.certs", icon: FileKey2 },
  { to: "/dns", labelKey: "nav.dns", icon: Workflow },
  { to: "/config", labelKey: "nav.config", icon: Shield },
  { to: "/settings", labelKey: "nav.settings", icon: Settings2 },
];

export function Layout() {
  const { t } = useTranslation();
  const { me, refresh } = useAuth();
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());

  return (
    <div className="ambient-bg min-h-svh md:h-svh md:grid md:grid-cols-[260px_1fr] md:overflow-hidden">
      {/* Desktop-only sidebar; height locked to the viewport */}
      <aside
        data-slot="app-sidebar"
        className="hidden h-svh flex-col border-r border-border/70 bg-sidebar/90 text-sidebar-foreground backdrop-blur-xl md:flex"
      >
        <div className="animate-slide shrink-0 px-5 py-6">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.homelab")}
              </div>
              <div className="text-lg font-semibold tracking-tight">
                {t("common.brand")}
              </div>
            </div>
          </div>
        </div>

        <nav className="stagger flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3">
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-all duration-[var(--dur-base)]",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "hover:bg-accent/80",
                  )
                }
              >
                <Icon className="size-4 opacity-80 transition-transform group-hover:scale-110" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </nav>

        <div className="shrink-0 space-y-3 border-t border-border/70 p-4 text-sm">
          <div className="truncate text-muted-foreground">
            {me?.authEnabled ? (
              me.user ? (
                me.user.email || me.user.name || me.user.sub
              ) : (
                t("common.signedOut")
              )
            ) : (
              <NavLink to="/settings" className="hover:text-foreground">
                {t("common.authDisabledSetup")}
              </NavLink>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <LanguageSelect compact />
            <Button
              variant="outline"
              size="icon"
              onClick={() => setTheme(toggleTheme())}
              aria-label={t("common.toggleTheme")}
            >
              {theme === "dark" ? (
                <Sun className="size-4" />
              ) : (
                <Moon className="size-4" />
              )}
            </Button>
            {me?.authEnabled && me.user ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  await refresh();
                }}
              >
                <LogOut className="size-4" />
                {t("common.logout")}
              </Button>
            ) : me?.authEnabled ? (
              <Button
                size="sm"
                onClick={() => (window.location.href = "/api/auth/login")}
              >
                {t("common.login")}
              </Button>
            ) : null}
          </div>
        </div>
      </aside>

      <div className="flex min-h-svh min-w-0 flex-col md:h-svh md:min-h-0 md:overflow-y-auto">
        <header className="flex items-center justify-between border-b border-border/70 bg-background/60 px-4 py-3 backdrop-blur-xl md:hidden">
          <div className="flex items-center gap-2 font-semibold">
            <BrandMark size="sm" className="rounded-lg" />
            {t("common.brand")}
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageSelect compact />
            <Button
              variant="outline"
              size="icon"
              onClick={() => setTheme(toggleTheme())}
              aria-label={t("common.toggleTheme")}
            >
              {theme === "dark" ? (
                <Sun className="size-4" />
              ) : (
                <Moon className="size-4" />
              )}
            </Button>
            {me?.authEnabled && me.user ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("common.logout")}
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  await refresh();
                }}
              >
                <LogOut className="size-4" />
              </Button>
            ) : me?.authEnabled ? (
              <Button
                size="sm"
                onClick={() => (window.location.href = "/api/auth/login")}
              >
                {t("common.login")}
              </Button>
            ) : null}
          </div>
        </header>

        <div className="flex gap-2 overflow-x-auto border-b border-border/70 px-3 py-2 md:hidden">
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary/80",
                  )
                }
              >
                <Icon className="size-3.5" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </div>

        <main
          data-slot="settings-content"
          className="settings-content mx-auto w-full max-w-[1120px] flex-1 animate-rise px-4 py-6 pb-24 md:px-8"
        >
          <Outlet />
        </main>
      </div>

      <UnappliedBar />
    </div>
  );
}
