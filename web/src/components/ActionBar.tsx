import { cn } from "@/lib/cn";
import { CircleAlert, X } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Pocket ID unsaved-changes bar: 52px inverse surface, warning dot, square buttons. */
export function ActionBar({
  label,
  detail,
  error,
  busy,
  actionsDisabled,
  primaryLabel,
  discardLabel,
  primaryDisabled,
  dismissLabel,
  onPrimary,
  onDiscard,
  onClearError,
}: {
  label: string;
  detail?: string | null;
  error?: string | null;
  busy?: boolean;
  actionsDisabled?: boolean;
  primaryLabel: string;
  discardLabel: string;
  primaryDisabled?: boolean;
  dismissLabel?: string;
  onPrimary: () => void;
  onDiscard: () => void;
  onClearError?: () => void;
}) {
  const column = useContentColumn();
  const message = error || label;
  const bloom = error ? "var(--destructive)" : "var(--warning)";

  return createPortal(
    <div
      className="pointer-events-none fixed z-50 flex justify-center px-4"
      style={{
        bottom: "calc(1.25rem + env(safe-area-inset-bottom))",
        left: column ? `${column.left}px` : 0,
        width: column ? `${column.width}px` : "100%",
      }}
    >
      <div
        role="region"
        aria-label={label}
        className={cn(
          "pointer-events-auto relative isolate flex w-max max-w-xl animate-rise items-center gap-1 overflow-hidden rounded-lg bg-inverse text-inverse-foreground shadow-overlay ring-1 ring-inset ring-(--inverse-border)",
          error ? "min-h-13 py-2 pr-2 pl-4" : "h-13 pr-2 pl-4",
        )}
      >
        <span
          aria-hidden
          key={error ? "error" : "pending"}
          className="animate-bloom pointer-events-none absolute inset-0 -z-10"
          style={{
            background: `radial-gradient(130% 150% at 50% 130%, color-mix(in srgb, ${bloom} 30%, transparent), transparent 70%)`,
          }}
        />

        <div className="flex min-w-0 flex-1 items-center gap-2.5 pe-2">
          {error ? (
            <CircleAlert
              className="size-3.5 shrink-0 text-destructive"
              aria-hidden
            />
          ) : (
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full bg-warning"
            />
          )}
          <p
            aria-live="assertive"
            className={cn(
              "min-w-0 text-sm font-medium",
              error ? "wrap-break-word whitespace-pre-wrap" : "truncate",
            )}
          >
            {message}
            {!error && detail ? (
              <span className="font-normal text-inverse-muted">
                {" "}
                · {detail}
              </span>
            ) : null}
          </p>
        </div>

        {error && onClearError ? (
          <button
            type="button"
            aria-label={dismissLabel}
            className="shrink-0 rounded-sm p-1.5 text-inverse-muted transition-colors hover:bg-inverse-hover hover:text-inverse-foreground"
            onClick={onClearError}
          >
            <X className="size-4" />
          </button>
        ) : null}

        <button
          type="button"
          disabled={busy || actionsDisabled}
          onClick={onDiscard}
          className="h-8.5 shrink-0 rounded-sm px-3 text-sm font-medium text-inverse-foreground transition-colors hover:bg-inverse-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {discardLabel}
        </button>
        <button
          type="button"
          disabled={busy || actionsDisabled || primaryDisabled}
          aria-busy={busy || undefined}
          onClick={onPrimary}
          className="h-8.5 shrink-0 rounded-sm bg-inverse-foreground px-3 text-sm font-medium text-inverse transition-colors hover:bg-[color-mix(in_srgb,var(--inverse-foreground)_88%,var(--inverse))] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span className={cn(busy && "animate-text-shimmer")}>
            {primaryLabel}
          </span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Follow the page column so the bar stays centered over the form, not the window. */
function useContentColumn() {
  const [column, setColumn] = useState<{ left: number; width: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;

    const measure = () => {
      const rect = main.getBoundingClientRect();
      setColumn((prev) =>
        prev && prev.left === rect.left && prev.width === rect.width
          ? prev
          : { left: rect.left, width: rect.width },
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    if (main.parentElement) observer.observe(main.parentElement);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return column;
}
