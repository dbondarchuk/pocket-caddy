import { cn } from "@/lib/cn";
import { Plus, X } from "lucide-react";
import { Button, Input } from "./ui";

export type HeaderPair = { name: string; value: string };

type HeaderPairsEditorProps = {
  values: HeaderPair[];
  onChange: (next: HeaderPair[]) => void;
  className?: string;
  namePlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
};

/** Editable list of request header name/value pairs. */
export function HeaderPairsEditor({
  values,
  onChange,
  className,
  namePlaceholder = "X-Header-Name",
  valuePlaceholder = "{http.auth.user.email}",
  addLabel = "Add header",
}: HeaderPairsEditorProps) {
  const list = values.length ? values : [{ name: "", value: "" }];

  function update(i: number, patch: Partial<HeaderPair>) {
    const next = list.map((row, idx) =>
      idx === i ? { ...row, ...patch } : row,
    );

    onChange(next);
  }

  function remove(i: number) {
    const next = list.filter((_, idx) => idx !== i);
    onChange(next.length ? next : [{ name: "", value: "" }]);
  }

  function add() {
    onChange([...list, { name: "", value: "" }]);
  }

  return (
    <div className={cn("space-y-2", className)}>
      {list.map((row, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            value={row.name}
            onChange={(e) => update(i, { name: e.target.value })}
            placeholder={namePlaceholder}
            className="min-w-0 flex-[0.9] font-mono text-[13px]"
            spellCheck={false}
            autoComplete="off"
            aria-label={`Header name ${i + 1}`}
          />
          <Input
            value={row.value}
            onChange={(e) => update(i, { value: e.target.value })}
            placeholder={valuePlaceholder}
            className="min-w-0 flex-[1.2] font-mono text-[13px]"
            spellCheck={false}
            autoComplete="off"
            aria-label={`Header value ${i + 1}`}
          />
          <button
            type="button"
            aria-label="Remove header"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={() => remove(i)}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" onClick={add}>
        <Plus className="size-3.5" />
        {addLabel}
      </Button>
    </div>
  );
}

export function compactHeaderPairs(values: HeaderPair[]): HeaderPair[] {
  return values
    .map((h) => ({ name: h.name.trim(), value: h.value.trim() }))
    .filter((h) => h.name || h.value);
}

/**
 * Authentik-style claim headers (Pocket ID / caddy-security).
 * Username maps to preferred_username (Pocket ID username).
 */
export const AUTHENTIK_CLAIM_HEADERS: HeaderPair[] = [
  { name: "X-authentik-username", value: "{http.auth.user.username}" },
  { name: "X-authentik-groups", value: "{http.auth.user.roles}" },
  { name: "X-authentik-email", value: "{http.auth.user.email}" },
  { name: "X-authentik-name", value: "{http.auth.user.name}" },
  { name: "X-authentik-uid", value: "{http.auth.user.sub}" },
];

/**
 * Merge preset headers in. Existing names keep their row but take the preset
 * value (so re-applying Authentik updates username → preferred_username).
 */
export function mergeHeaderPresets(
  current: HeaderPair[],
  presets: HeaderPair[],
): HeaderPair[] {
  const byName = new Map(
    presets
      .filter((h) => h.name.trim())
      .map((h) => [h.name.trim().toLowerCase(), h] as const),
  );

  const seen = new Set<string>();
  const merged: HeaderPair[] = [];
  for (const h of compactHeaderPairs(current)) {
    const key = h.name.toLowerCase();
    const preset = byName.get(key);
    if (preset) {
      merged.push({ name: preset.name, value: preset.value });
      seen.add(key);
    } else {
      merged.push(h);
    }
  }

  for (const h of presets) {
    const key = h.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;

    merged.push({ name: h.name.trim(), value: h.value.trim() });
  }

  return merged;
}
