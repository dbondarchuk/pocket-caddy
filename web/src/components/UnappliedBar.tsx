import { cn } from "@/lib/cn";
import { usePending } from "@/state/pending";
import { Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function UnappliedBar() {
  const { t } = useTranslation();
  const { count, items, busy, error, apply, discard, clearError } =
    usePending();

  if (count <= 0 && !error) return null;

  const label =
    count === 1
      ? t("pending.one")
      : count > 1
        ? t("pending.many", { count })
        : t("pending.applyFailed");

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4"
      role="status"
      aria-live="assertive"
    >
      <div
        className={cn(
          "pointer-events-auto w-full max-w-xl animate-rise overflow-hidden border border-border bg-card/95 shadow-lg backdrop-blur-xl",
          error ? "rounded-2xl" : "rounded-full",
          "dark:bg-[oklch(0.18_0.01_95/0.97)]",
        )}
      >
        {error ? (
          <div className="border-b border-destructive/30 bg-destructive/15 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-destructive">
                  {t("pending.couldNotApply")}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm leading-snug text-destructive/95">
                  {error}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("common.dismissError")}
                className="shrink-0 rounded-md p-1 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
                onClick={() => clearError()}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        ) : null}

        <div
          className={cn(
            "flex items-center gap-1 py-1.5 pl-5 pr-1.5",
            error && "rounded-b-2xl",
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{label}</div>
            {items[0]?.title ? (
              <div className="truncate text-xs text-muted-foreground">
                {items[0].title}
                {count > 1
                  ? ` ${t("common.moreCount", { count: count - 1 })}`
                  : ""}
              </div>
            ) : null}
          </div>

          <div className="mx-2 hidden h-6 w-px shrink-0 bg-border sm:block" />

          <button
            type="button"
            disabled={busy || count === 0}
            onClick={() => void discard().catch(() => undefined)}
            className="shrink-0 rounded-full px-3 py-2 text-sm font-medium text-foreground/90 transition-colors hover:bg-accent disabled:opacity-50"
          >
            {t("common.discard")}
          </button>
          <button
            type="button"
            disabled={busy || count === 0}
            onClick={() => void apply().catch(() => undefined)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("common.apply")}
          </button>
        </div>
      </div>
    </div>
  );
}
