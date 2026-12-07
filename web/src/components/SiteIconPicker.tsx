import { Button, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ImageOff, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type SiteIconValue = {
  iconUrl: string;
  darkIconUrl: string;
};

type LogoPreset = {
  name: string;
  reference: string;
  logoUrl: string;
  darkLogoUrl?: string | null;
};

function parseHttpUrl(value: string): string | null {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:"
      ? trimmed
      : null;
  } catch {
    return null;
  }
}

function IconTile({
  src,
  label,
  className,
}: {
  src: string | null;
  label: string;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [src]);

  return (
    <div
      className={cn(
        "flex h-full items-center justify-center overflow-hidden",
        className,
      )}
      title={label}
    >
      {src && !broken ? (
        <img
          src={src}
          alt=""
          className="size-full object-contain p-1.5"
          onError={() => setBroken(true)}
        />
      ) : (
        <ImageOff className="size-4 text-muted-foreground/70" />
      )}
    </div>
  );
}

export function SiteIconPicker({
  value,
  onChange,
  clientName,
}: {
  value: SiteIconValue;
  onChange: (next: SiteIconValue) => void;
  clientName?: string;
}) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [presets, setPresets] = useState<LogoPreset[]>([]);
  const [presetsQuery, setPresetsQuery] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const pastedUrl = useMemo(() => parseHttpUrl(search), [search]);
  const hasIcon = Boolean(value.iconUrl || value.darkIconUrl);
  const lightSrc = value.iconUrl || value.darkIconUrl || null;
  const darkSrc = value.darkIconUrl || value.iconUrl || null;
  const monogram = (clientName || "?").trim().charAt(0).toUpperCase() || "?";

  useEffect(() => {
    if (!open) return;

    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // `.glass` cards create stacking contexts (backdrop-filter), so raise this
  // card while open or the absolute panel paints under the next card.
  useEffect(() => {
    const card = rootRef.current?.closest(".glass") as HTMLElement | null;
    if (!card || !open) return;

    const prevPosition = card.style.position;
    const prevZ = card.style.zIndex;
    card.style.position = "relative";
    card.style.zIndex = "50";
    return () => {
      card.style.position = prevPosition;
      card.style.zIndex = prevZ;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (pastedUrl) {
      setPresets([]);
      setPresetsQuery(null);
      setError(null);
      return;
    }

    const q = search.trim();
    const id = ++requestId.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api<LogoPreset[]>(
        `/api/pocketid/logo-presets?search=${encodeURIComponent(q)}`,
      )
        .then((list) => {
          if (id !== requestId.current) return;

          setPresets(Array.isArray(list) ? list : []);
          setPresetsQuery(q);
          setError(null);
        })
        .catch((e: Error) => {
          if (id !== requestId.current) return;

          setPresets([]);
          setPresetsQuery(q);
          setError(e.message || "Could not load icons");
        })
        .finally(() => {
          if (id === requestId.current) setLoading(false);
        });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [open, search, pastedUrl]);

  function selectPreset(preset: LogoPreset) {
    onChange({
      iconUrl: preset.logoUrl,
      darkIconUrl: preset.darkLogoUrl?.trim() || "",
    });

    setOpen(false);
    setSearch("");
  }

  function applyUrl(url: string, asDark = false) {
    if (asDark) {
      onChange({
        iconUrl: value.iconUrl || url,
        darkIconUrl: url,
      });
    } else {
      onChange({
        iconUrl: url,
        darkIconUrl: value.darkIconUrl || "",
      });
    }

    setSearch("");
  }

  function clear() {
    onChange({ iconUrl: "", darkIconUrl: "" });
    setOpen(false);
    setSearch("");
  }

  return (
    <div ref={rootRef} className="relative">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="group relative flex size-16 shrink-0 overflow-hidden rounded-xl border border-border/80 bg-muted/30 shadow-sm outline-none ring-offset-background transition hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
          title="Choose icon"
        >
          {hasIcon ? (
            <div className="grid size-full grid-cols-2">
              <IconTile src={lightSrc} label="Light" className="bg-white" />
              <IconTile src={darkSrc} label="Dark" className="bg-zinc-900" />
            </div>
          ) : (
            <span className="flex size-full items-center justify-center text-lg font-semibold text-muted-foreground">
              {monogram}
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Icon</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Search Pocket ID’s icon library, or paste an image URL. Synced to
            the OIDC client on save.
          </p>
          {hasIcon ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1 h-7 px-2 text-xs text-muted-foreground"
              onClick={clear}
            >
              <X className="size-3.5" />
              Remove
            </Button>
          ) : null}
        </div>
      </div>

      {open ? (
        <div
          id={panelId}
          className="absolute left-0 top-full z-50 mt-2 w-[min(100%,22rem)] overflow-hidden rounded-xl border border-border bg-card shadow-lg"
        >
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && pastedUrl) {
                  e.preventDefault();
                  applyUrl(pastedUrl, false);
                  setOpen(false);
                }
              }}
              placeholder="Search icons or paste URL"
              className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
              autoFocus
            />
          </div>

          <div className="max-h-80 overflow-y-auto p-2">
            {pastedUrl ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-border/80 p-2 text-left text-xs hover:bg-muted/40"
                  onClick={() => {
                    applyUrl(pastedUrl, false);
                    setOpen(false);
                  }}
                >
                  <div className="mb-1 h-12 rounded-md bg-white">
                    <IconTile src={pastedUrl} label="Light" />
                  </div>
                  Use as light
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-border/80 p-2 text-left text-xs hover:bg-muted/40"
                  onClick={() => {
                    applyUrl(pastedUrl, true);
                    setOpen(false);
                  }}
                >
                  <div className="mb-1 h-12 rounded-md bg-zinc-900">
                    <IconTile src={pastedUrl} label="Dark" />
                  </div>
                  Use as dark
                </button>
              </div>
            ) : (
              <>
                {loading && presets.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                    Searching…
                  </p>
                ) : null}
                {!loading && presets.length === 0 && presetsQuery !== null ? (
                  <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                    {error ||
                      (presetsQuery
                        ? `No icons match “${presetsQuery}”`
                        : "No icons available (is Pocket ID’s icon library enabled?)")}
                  </p>
                ) : null}
                <div className="grid grid-cols-3 gap-1.5">
                  {presets.map((preset) => (
                    <button
                      key={preset.reference}
                      type="button"
                      title={preset.name}
                      onClick={() => selectPreset(preset)}
                      className="overflow-hidden rounded-lg border border-transparent hover:border-ring hover:bg-muted/30 focus-visible:border-ring focus-visible:outline-none"
                    >
                      <div className="grid h-14 grid-cols-2">
                        <IconTile
                          src={preset.logoUrl}
                          label={`${preset.name} light`}
                          className="bg-white"
                        />
                        <IconTile
                          src={preset.darkLogoUrl || preset.logoUrl}
                          label={`${preset.name} dark`}
                          className="bg-zinc-900"
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            Icons from{" "}
            <a
              href="https://selfh.st/icons"
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 hover:underline"
            >
              selfh.st
            </a>{" "}
            via Pocket ID
          </div>
        </div>
      ) : null}
    </div>
  );
}
