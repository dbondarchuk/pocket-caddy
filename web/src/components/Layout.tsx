import { api } from "@/lib/api";
import { getStoredTheme, toggleTheme, type ThemeMode } from "@/lib/theme";
import { useAuth } from "@/state/auth";
import {
  AlertTriangle,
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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BrandMark } from "./BrandMark";
import { LanguageSelect } from "./LanguageSelect";
import { UnappliedBar } from "./UnappliedBar";
import { Alert, Button } from "./ui";

function userLabel(user: {
  name: string | null;
  email: string | null;
  sub: string;
}) {
  return user.name || user.email || user.sub;
}

function userInitial(user: {
  name: string | null;
  email: string | null;
  sub: string;
}) {
  const letter = userLabel(user).trim().charAt(0);

  return letter ? letter.toUpperCase() : "?";
}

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

/** Glides the selected fill between nav rows. The first placement does not move. */
function useNavIndicator<T extends HTMLElement>(pathname: string) {
  const navRef = useRef<T>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  const place = (animate: boolean) => {
    const nav = navRef.current;
    const indicator = indicatorRef.current;
    if (!nav || !indicator || nav.getClientRects().length === 0) return;

    const active = nav.querySelector<HTMLElement>("[aria-current='page']");
    if (!active) return;

    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (!animate || !placed.current || reduce) {
      indicator.style.transition = "none";
    }

    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.height = `${active.offsetHeight}px`;
    indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    indicator.style.opacity = "1";

    if (!animate || !placed.current || reduce) {
      indicator.getBoundingClientRect();
      indicator.style.transition = "";
    }

    placed.current = true;
  };

  useLayoutEffect(() => {
    place(true);
  }, [pathname]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const observer = new ResizeObserver(() => place(false));
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);

  return { navRef, indicatorRef };
}

export function Layout() {
  const { t } = useTranslation();
  const { me, refresh } = useAuth();
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const location = useLocation();
  const navigate = useNavigate();
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let disposed = false;
    const check = async () => {
      try {
        const { connected } = await api<{ connected: boolean }>(
          "/api/caddy/status",
        );

        if (!disposed) setOffline(!connected);
      } catch {
        // A failed Pocket-Caddy request tells us nothing about Caddy connectivity.
      }
    };

    void check();
    const timer = window.setInterval(() => {
      if (!document.hidden) void check();
    }, 30000);

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [location.pathname]);

  const desktopNav = useNavIndicator<HTMLElement>(location.pathname);
  const mobileNav = useNavIndicator<HTMLDivElement>(location.pathname);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor = (event.target as Element | null)?.closest("a");
      if (
        !anchor ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download")
      ) {
        return;
      }

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }

      if (
        !document.startViewTransition ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      const to = `${url.pathname}${url.search}${url.hash}`;
      document.startViewTransition(() => {
        flushSync(() => {
          navigate(to);
        });
      });
    }

    // Capture runs before React Router's click handler, so the route change
    // happens inside the view transition instead of after it has already started.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigate]);

  return (
    <div className="backdrop relative isolate flex min-h-svh md:h-svh md:gap-2 md:overflow-hidden md:p-2">
      <img
        src="/backdrop.avif"
        alt=""
        className="backdrop-photo pointer-events-none fixed inset-0 -z-10 hidden size-full object-cover md:block"
      />
      {/* Desktop-only glass sidebar, inset over the photo */}
      <aside
        data-slot="app-sidebar"
        className="backdrop-sidebar hidden w-64 shrink-0 flex-col overflow-hidden rounded-2xl bg-sidebar/60 text-sidebar-foreground backdrop-blur-[34px] backdrop-saturate-150 md:flex md:h-full"
      >
        <div className="shrink-0 px-3 pt-4">
          <div className="flex h-10.5 items-center gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-2 px-1">
              <BrandMark size="xs" />
              <div className="truncate font-display text-lg leading-none tracking-[-0.01em]">
                {t("common.brand")}
              </div>
            </div>
            <button
              type="button"
              className="flex size-8.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-(--dur-fast) hover:bg-fill-hover hover:text-foreground"
              onClick={() => setTheme(toggleTheme())}
              aria-label={t("common.toggleTheme")}
            >
              {theme === "dark" ? (
                <Sun className="size-4" />
              ) : (
                <Moon className="size-4" />
              )}
            </button>
          </div>
        </div>

        <nav
          ref={desktopNav.navRef}
          className="relative isolate mt-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3"
        >
          <span
            ref={desktopNav.indicatorRef}
            aria-hidden
            className="nav-indicator pointer-events-none absolute top-0 left-0 z-0 rounded-sm bg-fill-selected opacity-0 transition-[transform,width,height] duration-(--dur-base) ease-in-out"
          />
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className="nav-row group relative z-10 flex h-9 items-center gap-3 rounded-sm ps-4 pe-3 text-sm font-medium text-muted-foreground outline-none transition-colors duration-(--dur-fast) before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:bg-fill-hover before:opacity-0 before:transition-opacity before:duration-(--dur-fast) hover:text-foreground hover:before:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring aria-[current=page]:text-foreground aria-[current=page]:hover:before:opacity-0"
              >
                <Icon className="size-[17px] shrink-0 text-muted-foreground group-aria-[current=page]:text-foreground" />
                <span className="grid min-w-0 flex-1">
                  <span className="nav-row-plain col-start-1 row-start-1 truncate">
                    {t(item.labelKey)}
                  </span>
                  <span
                    aria-hidden
                    className="nav-row-strong col-start-1 row-start-1 truncate font-semibold"
                  >
                    {t(item.labelKey)}
                  </span>
                </span>
              </NavLink>
            );
          })}
        </nav>

        <div className="shrink-0 space-y-3 border-t border-border/70 p-3 text-sm">
          {me?.authEnabled && me.user ? (
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-selected text-sm font-medium text-foreground"
              >
                {userInitial(me.user)}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {userLabel(me.user)}
              </span>
              <button
                type="button"
                className="flex size-8.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-(--dur-fast) hover:bg-fill-hover hover:text-foreground"
                aria-label={t("common.logout")}
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  await refresh();
                }}
              >
                <LogOut className="size-4" />
              </button>
            </div>
          ) : (
            <div className="truncate px-1 text-muted-foreground">
              {me?.authEnabled ? (
                t("common.signedOut")
              ) : (
                <NavLink to="/settings" className="hover:text-foreground">
                  {t("common.authDisabledSetup")}
                </NavLink>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2 px-1">
            <LanguageSelect compact />
            {me?.authEnabled && !me.user ? (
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

      <div className="backdrop-panel flex min-h-svh min-w-0 flex-1 flex-col bg-surface md:h-full md:min-h-0 md:overflow-y-auto md:rounded-2xl">
        <header className="flex items-center justify-between border-b border-border bg-surface px-4 py-3 md:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <BrandMark size="xs" />
            <div className="truncate font-display text-lg leading-none tracking-[-0.01em]">
              {t("common.brand")}
            </div>
            <button
              type="button"
              className="flex size-8.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-(--dur-fast) hover:bg-fill-hover hover:text-foreground"
              onClick={() => setTheme(toggleTheme())}
              aria-label={t("common.toggleTheme")}
            >
              {theme === "dark" ? (
                <Sun className="size-4" />
              ) : (
                <Moon className="size-4" />
              )}
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageSelect flag />
            {me?.authEnabled && me.user ? (
              <div className="flex items-center gap-1">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-selected text-sm font-medium text-foreground"
                >
                  {userInitial(me.user)}
                </span>
                <button
                  type="button"
                  className="flex size-8.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-(--dur-fast) hover:bg-fill-hover hover:text-foreground"
                  aria-label={t("common.logout")}
                  onClick={async () => {
                    await fetch("/api/auth/logout", { method: "POST" });
                    await refresh();
                  }}
                >
                  <LogOut className="size-4" />
                </button>
              </div>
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

        <div
          ref={mobileNav.navRef}
          className="relative isolate flex gap-2 overflow-x-auto border-b border-border/70 px-3 py-2 md:hidden"
        >
          <span
            ref={mobileNav.indicatorRef}
            aria-hidden
            className="nav-indicator pointer-events-none absolute top-0 left-0 z-0 rounded-sm bg-fill-selected opacity-0 transition-[transform,width,height] duration-(--dur-base) ease-in-out"
          />
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className="relative z-10 inline-flex h-9 items-center gap-1.5 rounded-sm px-3 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors duration-(--dur-fast) before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:bg-fill-hover before:opacity-0 before:transition-opacity before:duration-(--dur-fast) hover:text-foreground hover:before:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:hover:before:opacity-0"
              >
                <Icon className="size-3.5 shrink-0" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </div>

        {offline && (
          <Alert
            variant="destructive"
            className="flex shrink-0 items-center gap-2 rounded-none border-x-0 py-1.5 px-4 md:px-8"
          >
            <AlertTriangle aria-hidden />
            <span className="flex-1 text-sm font-medium">
              {t("common.caddyOffline")}
            </span>
            <Button
              variant="secondary"
              size="sm"
              className="h-7"
              onClick={() => window.location.reload()}
            >
              {t("common.reload")}
            </Button>
          </Alert>
        )}
        <main
          data-slot="settings-content"
          className="settings-content mx-auto w-full flex-1 animate-rise px-4 py-6 pb-24 md:px-8 md:pt-10"
        >
          <Outlet />
        </main>
      </div>

      <UnappliedBar />
    </div>
  );
}
