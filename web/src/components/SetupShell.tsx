import { getStoredTheme, toggleTheme, type ThemeMode } from "@/lib/theme";
import { Moon, Sun } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "./ui";

export function SetupShell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());

  return (
    <div className="ambient-bg relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 opacity-40">
        <div className="absolute -left-24 top-24 size-72 rounded-full bg-foreground/5 blur-3xl" />
        <div className="absolute -right-16 bottom-10 size-80 rounded-full bg-foreground/5 blur-3xl" />
      </div>

      <header className="relative z-10 flex items-center justify-between px-5 py-4 md:px-8">
        <div className="animate-slide flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <span className="text-sm font-bold">PC</span>
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">
              Pocket-Caddy
            </div>
            <div className="text-xs text-muted-foreground">Setup wizard</div>
          </div>
        </div>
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
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[720px] flex-col px-4 pb-16 pt-4 md:pt-10">
        {children}
      </main>
    </div>
  );
}
