import { cn } from "@/lib/cn";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui";

type CopyBlockProps = {
  value: string;
  /** Shown above the block */
  label?: string;
  /** Treat as a shell command (subtle prompt styling) */
  command?: boolean;
  className?: string;
  /** Max visible lines before scrolling */
  maxLines?: number;
};

export function CopyBlock({
  value,
  label,
  command = false,
  className,
  maxLines = 12,
}: CopyBlockProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;

    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
    }
  }

  const defaultHeader = command ? t("common.command") : t("common.copy");

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-border/80 bg-muted/40",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5">
        <span className="truncate text-xs font-medium text-muted-foreground">
          {label ?? defaultHeader}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={() => void copy()}
          aria-label={copied ? t("common.copied") : t("common.copy")}
        >
          {copied ? (
            <Check className="size-3.5 text-success animate-scale" />
          ) : (
            <Copy className="size-3.5" />
          )}
        </Button>
      </div>
      <pre
        className="overflow-x-auto overflow-y-auto px-3 py-2.5 font-mono text-xs leading-relaxed text-foreground"
        style={{ maxHeight: `${maxLines * 1.625}rem` }}
      >
        {command ? (
          <code className="flex gap-2">
            <span className="select-none text-muted-foreground">$</span>
            <span className="min-w-0 whitespace-pre-wrap break-all">
              {value}
            </span>
          </code>
        ) : (
          <code className="whitespace-pre-wrap break-all">{value}</code>
        )}
      </pre>
    </div>
  );
}
