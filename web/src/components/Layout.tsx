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
import { NavLink, Outlet } from "react-router-dom";
import { UnappliedBar } from "./UnappliedBar";
import { Button } from "./ui";

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/sites", label: "Sites", icon: Globe2 },
  { to: "/certs", label: "Certificates", icon: FileKey2 },
  { to: "/dns", label: "DNS", icon: Workflow },
  { to: "/config", label: "Config", icon: Shield },
  { to: "/settings", label: "Settings", icon: Settings2 },
];

export function Layout() {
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
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <span className="text-sm font-bold">PC</span>
            </div>
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Homelab
              </div>
              <div className="text-lg font-semibold tracking-tight">
                Pocket-Caddy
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
                {item.label}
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
                "Signed out"
              )
            ) : (
              <NavLink to="/settings" className="hover:text-foreground">
                Auth disabled · set up
              </NavLink>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setTheme(toggleTheme())}
              aria-label="Toggle theme"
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
                Logout
              </Button>
            ) : me?.authEnabled ? (
              <Button
                size="sm"
                onClick={() => (window.location.href = "/api/auth/login")}
              >
                Login
              </Button>
            ) : null}
          </div>
        </div>
      </aside>

      <div className="flex min-h-svh min-w-0 flex-col md:h-svh md:min-h-0 md:overflow-y-auto">
        <header className="flex items-center justify-between border-b border-border/70 bg-background/60 px-4 py-3 backdrop-blur-xl md:hidden">
          <div className="flex items-center gap-2 font-semibold">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs text-primary-foreground">
              PC
            </div>
            Pocket-Caddy
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setTheme(toggleTheme())}
              aria-label="Toggle theme"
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
                aria-label="Logout"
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
                Login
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
                {item.label}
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
