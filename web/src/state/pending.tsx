import { api } from "@/lib/api";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type PendingItem = {
  id: string;
  kind: string;
  title: string;
  detail?: string;
  updatedAt?: number;
};

type PendingCtx = {
  count: number;
  items: PendingItem[];
  loading: boolean;
  busy: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  apply: () => Promise<void>;
  discard: () => Promise<void>;
  clearError: () => void;
};

const Ctx = createContext<PendingCtx | null>(null);

export function PendingProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<PendingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ count: number; items: PendingItem[] }>(
        "/api/pending",
      );

      setItems(data.items ?? []);
      // Do not clear apply errors here — focus/polling would hide them.
    } catch {
      // Don't block UI if pending check fails (e.g. during setup)
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("pocket-caddy:pending-changed", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pocket-caddy:pending-changed", onFocus);
    };
  }, [refresh]);

  const clearError = useCallback(() => setError(null), []);

  const apply = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/pending/apply", { method: "POST", json: {} });
      setError(null);
      await refresh();
      window.dispatchEvent(new Event("pocket-caddy:pending-changed"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const discard = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/pending/discard", { method: "POST", json: {} });
      await refresh();
      window.dispatchEvent(new Event("pocket-caddy:pending-changed"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  return (
    <Ctx.Provider
      value={{
        count: items.length,
        items,
        loading,
        busy,
        error,
        refresh,
        apply,
        discard,
        clearError,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function usePending() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePending requires PendingProvider");

  return ctx;
}

/** Notify the floating bar that pending state may have changed. */
export function notifyPendingChanged() {
  window.dispatchEvent(new Event("pocket-caddy:pending-changed"));
}
