import { getStoredTheme, toggleTheme, type ThemeMode } from "@/lib/theme";
import { Moon, Sun } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BrandMark } from "./BrandMark";
import { LanguageSelect } from "./LanguageSelect";
import { Button } from "./ui";

export function SetupShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());

  return (
    <div className="backdrop relative isolate min-h-screen overflow-hidden">
      <img
        src="/backdrop.avif"
        alt=""
        className="backdrop-photo pointer-events-none fixed inset-0 -z-10 hidden size-full object-cover md:block"
      />

      <header className="relative z-10 flex items-center justify-between gap-3 px-5 py-4 md:px-8">
        <div className="animate-slide flex min-w-0 items-center gap-3">
          <BrandMark size="sm" className="size-9 shrink-0 rounded-xl" />
          <div className="min-w-0">
            <div className="font-display text-sm font-normal tracking-[-0.01em]">
              {t("common.brand")}
            </div>
            <div className="text-xs text-muted-foreground">
              {t("setup.wizard")}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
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
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-180 flex-col px-4 pb-16 pt-4 md:pt-10">
        {children}
      </main>
    </div>
  );
}
