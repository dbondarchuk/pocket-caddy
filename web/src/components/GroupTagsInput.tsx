import { cn } from "@/lib/cn";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui";

export type PocketGroup = {
  id: string;
  name: string;
  friendlyName?: string;
};

function groupLabel(g: PocketGroup): string {
  const friendly = g.friendlyName?.trim();
  if (friendly && friendly !== g.name) return `${friendly} (${g.name})`;

  return g.name || g.id;
}

type GroupTagsInputProps = {
  groups: PocketGroup[];
  value: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
};

/** Tag-style multi-select for Pocket ID groups. */
export function GroupTagsInput({
  groups,
  value,
  onChange,
  placeholder,
}: GroupTagsInputProps) {
  const { t } = useTranslation();
  const resolvedPlaceholder = placeholder ?? t("groups.addPlaceholder");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const selected = value
    .map((id) => byId.get(id))
    .filter(Boolean) as PocketGroup[];

  const available = groups.filter((g) => {
    if (value.includes(g.id)) return false;

    const q = query.trim().toLowerCase();
    if (!q) return true;

    return (
      g.name.toLowerCase().includes(q) ||
      (g.friendlyName?.toLowerCase().includes(q) ?? false)
    );
  });

  function add(id: string) {
    if (!value.includes(id)) onChange([...value, id]);
    setQuery("");
    setOpen(false);
  }

  function remove(id: string) {
    onChange(value.filter((v) => v !== id));
  }

  return (
    <div className="space-y-2">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background/70 px-2 py-1.5">
        {selected.map((g) => (
          <span
            key={g.id}
            className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs font-medium text-secondary-foreground"
          >
            {groupLabel(g)}
            <button
              type="button"
              aria-label={`Remove ${groupLabel(g)}`}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => remove(g.id)}
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() => setOpen((o) => !o)}
        >
          {resolvedPlaceholder}
          <ChevronsUpDown className="size-3 opacity-60" />
        </button>
      </div>

      {open ? (
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("groups.searchPlaceholder")}
            className="w-full border-b border-border bg-transparent px-3 py-2 text-sm outline-none"
          />
          <ul className="max-h-48 overflow-auto py-1">
            {available.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                {groups.length === 0
                  ? t("groups.noneLoaded")
                  : t("groups.noMatch")}
              </li>
            ) : (
              available.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent",
                    )}
                    onClick={() => add(g.id)}
                  >
                    <span>{groupLabel(g)}</span>
                    <Check className="size-3.5 opacity-0" />
                  </button>
                </li>
              ))
            )}
          </ul>
          <div className="border-t border-border p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => setOpen(false)}
            >
              {t("common.close")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
