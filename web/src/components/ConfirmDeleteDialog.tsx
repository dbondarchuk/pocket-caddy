import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
} from "@/components/ui";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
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

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogContent
        className="border-destructive/40 sm:max-w-md"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{resolvedTitle}</DialogTitle>
          <DialogDescription>{resolvedDescription}</DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          {t("common.typeToConfirm", { label: confirmLabel })}
        </p>
        <div className="flex items-center gap-2">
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

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter>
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
