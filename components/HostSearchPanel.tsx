"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import HostRows from "@/components/HostRows";
import type { Host } from "@/components/HostsTable";
import { Notice } from "@/components/ui";

export default function HostSearchPanel({
  irEnabled,
}: {
  irEnabled: boolean;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Host[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!q.trim()) {
      setItems(null);
      setError(null);
      return;
    }
    // Abort the prior in-flight request so a slow earlier query can't resolve
    // after a newer one and overwrite the result the operator is looking at.
    const controller = new AbortController();
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await fetch(
          `/api/hosts/search?q=${encodeURIComponent(q.trim())}`,
          { cache: "no-store", signal: controller.signal },
        );
        const j = await r.json();
        if (!j.ok) throw new Error(j.error ?? "search failed");
        setItems(j.items as Host[]);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [q]);

  const term = q.trim();
  return (
    <div>
      <label className="flex items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-900/30 px-4 focus-within:border-neutral-600">
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-neutral-400" />
        ) : (
          <Search className="h-4 w-4 shrink-0 text-neutral-500" strokeWidth={2} />
        )}
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search by hostname"
          placeholder="Search by any part of a hostname"
          className="w-full bg-transparent py-3 text-[15px] text-neutral-100 outline-none! placeholder:text-neutral-500"
        />
      </label>
      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {!error && items && term && !loading && items.length === 0 && (
        <p className="mt-3 px-1 text-sm text-neutral-400">No hosts match &ldquo;{term}&rdquo;.</p>
      )}
      {!error && items && items.length > 0 && (
        <div className="mt-3">
          <HostRows hosts={items} irEnabled={irEnabled} meta={(h) => (h.last_seen ? `last seen ${h.last_seen.slice(0, 10)}` : null)} />
        </div>
      )}
    </div>
  );
}
