import { cn } from "@/lib/cn";
import { useAuth } from "@/state/auth";
import type { TFunction } from "i18next";
import { Eye, EyeOff, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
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

type PreviewUser = {
  sub: string;
  email: string | null;
  name: string | null;
  groups: string[];
};

const AUTH_USER_PLACEHOLDER = /^\{http\.auth\.user\.([a-z0-9_|]+)\}$/i;

/** Approximate what Caddy/Pocket ID would inject for the admin session. */
export function previewHeaderValue(
  raw: string,
  user: PreviewUser | null | undefined,
  t: TFunction,
): { text: string; approximated: boolean } {
  const value = raw.trim();
  if (!value) return { text: "", approximated: false };

  const m = value.match(AUTH_USER_PLACEHOLDER);
  if (!m) return { text: value, approximated: false };

  if (!user) {
    return { text: t("headers.signInPreview"), approximated: true };
  }

  const empty = t("headers.emptyValue");
  const key = m[1].toLowerCase();
  const emailLocal = user.email?.split("@")[0]?.trim() || "";
  switch (key) {
    case "email":
      return { text: user.email || empty, approximated: false };
    case "name":
      return { text: user.name || empty, approximated: false };
    case "groups":
    case "roles":
      return {
        text: user.groups.length ? user.groups.join(",") : empty,
        approximated: false,
      };
    case "sub":
    case "id":
      return { text: user.sub || empty, approximated: false };
    case "username":
    case "preferred_username":
      // Admin session stores email/name/sub, not Pocket ID preferred_username.
      return {
        text: emailLocal || user.name || user.sub || empty,
        approximated: true,
      };
    default:
      return { text: `(unknown: ${key})`, approximated: true };
  }
}

/** Editable list of request header name/value pairs. */
export function HeaderPairsEditor({
  values,
  onChange,
  className,
  namePlaceholder = "X-Header-Name",
  valuePlaceholder = "{http.auth.user.email}",
  addLabel,
}: HeaderPairsEditorProps) {
  const { t } = useTranslation();
  const resolvedAddLabel = addLabel ?? t("headers.add");
  const { me } = useAuth();
  const [showPreview, setShowPreview] = useState(false);
  const list = useMemo(
    () => (values.length ? values : [{ name: "", value: "" }]),
    [values],
  );

  const previewRows = useMemo(
    () =>
      compactHeaderPairs(list).map((row) => ({
        name: row.name,
        template: row.value,
        ...previewHeaderValue(row.value, me?.user ?? null, t),
      })),
    [list, me?.user, t],
  );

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
            aria-label={t("headers.nameAria", { n: i + 1 })}
          />
          <Input
            value={row.value}
            onChange={(e) => update(i, { value: e.target.value })}
            placeholder={valuePlaceholder}
            className="min-w-0 flex-[1.2] font-mono text-[13px]"
            spellCheck={false}
            autoComplete="off"
            aria-label={t("headers.valueAria", { n: i + 1 })}
          />
          <button
            type="button"
            aria-label={t("headers.removeAria")}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={() => remove(i)}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={add}>
          <Plus className="size-3.5" />
          {resolvedAddLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setShowPreview((v) => !v)}
          aria-expanded={showPreview}
        >
          {showPreview ? (
            <EyeOff className="size-3.5" />
          ) : (
            <Eye className="size-3.5" />
          )}
          {showPreview ? t("headers.hidePreview") : t("headers.preview")}
        </Button>
      </div>
      {showPreview ? (
        <div className="rounded-xl border border-dashed border-border/80 bg-muted/15 px-3 py-2.5">
          <p className="mb-2 text-xs text-muted-foreground">
            {t("headers.previewHint")}
          </p>
          {previewRows.length ? (
            <ul className="space-y-1.5 font-mono text-[12px]">
              {previewRows.map((row) => (
                <li
                  key={`${row.name}:${row.template}`}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                >
                  <span className="font-medium text-foreground">
                    {row.name}
                  </span>
                  <span className="text-muted-foreground">→</span>
                  <span className="break-all text-foreground">{row.text}</span>
                  {row.approximated ? (
                    <span className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      {t("headers.approx")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("headers.emptyPreview")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function compactHeaderPairs(values: HeaderPair[]): HeaderPair[] {
  return values
    .map((h) => ({ name: h.name.trim(), value: h.value.trim() }))
    .filter((h) => h.name || h.value);
}

/**
 * Forward-auth identity headers (Pocket ID claims → upstream).
 * Groups come from Pocket ID `groups` (userinfo), not caddy-security roles.
 */
export const FORWARD_AUTH_CLAIM_HEADERS: HeaderPair[] = [
  { name: "X-Forwarded-User", value: "{http.auth.user.username}" },
  { name: "X-Forwarded-Groups", value: "{http.auth.user.groups}" },
  { name: "X-Forwarded-Email", value: "{http.auth.user.email}" },
  { name: "X-Forwarded-Name", value: "{http.auth.user.name}" },
];

/**
 * Merge preset headers in. Existing names keep their row but take the preset
 * value (so re-applying updates claim mappings).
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
