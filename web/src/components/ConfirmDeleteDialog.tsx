import { Button, Field, Input } from "@/components/ui";
import { Check, Copy, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

export function ConfirmDeleteDialog({
  open,
  title,
  description,
  confirmValue,
  confirmLabel = "hostname",
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title?: string;
  description?: string;
  /** Exact string the user must type to enable delete */
  confirmValue: string;
  confirmLabel?: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t("deleteDialog.title");
  const resolvedDescription = description ?? t("deleteDialog.description");
  const titleId = useId();
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;

    setTyped("");
    setCopied(false);
  }, [open, confirmValue]);

  useEffect(() => {
    if (!copied) return;

    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!open) return;

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onCancel();
    }

    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const matches = typed.trim() === confirmValue.trim();

  async function copyValue() {
    try {
      await navigator.clipboard.writeText(confirmValue);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = confirmValue;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }

    setCopied(true);
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-4 sm:items-center"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-rise w-full max-w-md rounded-2xl border border-destructive/40 bg-card p-5 shadow-xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-lg font-semibold tracking-tight">
              {resolvedTitle}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {resolvedDescription}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            disabled={busy}
            className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
            onClick={onCancel}
          >
            <X className="size-4" />
          </button>
        </div>

        <p className="mb-2 text-sm text-muted-foreground">
          {t("common.typeToConfirm", { label: confirmLabel })}
        </p>
        <div className="mb-4 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg border border-border/80 bg-muted/40 px-3 py-2 font-mono text-sm">
            {confirmValue}
          </code>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={
              copied
                ? t("common.copied")
                : t("common.copyValue", { label: confirmLabel })
            }
            onClick={() => void copyValue()}
          >
            {copied ? (
              <Check className="size-4 text-success" />
            ) : (
              <Copy className="size-4" />
            )}
          </Button>
        </div>

        <Field label={t("common.confirmField", { label: confirmLabel })}>
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={confirmValue}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter" && matches && !busy) onConfirm();
            }}
          />
        </Field>

        {error ? (
          <p className="mb-3 text-sm text-destructive">{error}</p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            loading={busy}
            disabled={busy || !matches}
            onClick={onConfirm}
          >
            {t("common.delete")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
