"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import HostsTable, { type Host } from "@/components/HostsTable";
import { EmptyRow, Notice, Section, SkeletonRows, quietButton } from "@/components/ui";

type GroupSummary = {
  id: string;
  name: string;
  group_type?: string;
  description?: string;
};

export default function HostsTablePanel() {
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [all, setAll] = useState(false);

  const loadGroups = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/hosts/groups/list", { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error ?? "load failed");
      setGroups(j.items as GroupSummary[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGroups();
  }, []);

  const shown = all ? groups : groups?.slice(0, 8);
  return (
    <Section title="Host groups" count={groups?.length} hint="Open a group to see its hosts.">
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : loading || !groups ? (
        <SkeletonRows rows={3} className="h-12" />
      ) : groups.length === 0 ? (
        <EmptyRow>This tenant has no host groups.</EmptyRow>
      ) : (
        <>
          <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
            {shown?.map((g) => (
              <GroupRow key={g.id} group={g} />
            ))}
          </ul>
          {groups.length > 8 && !all && (
            <button type="button" onClick={() => setAll(true)} className={`${quietButton} mt-2.5 w-full`}>
              Show all {groups.length}
            </button>
          )}
        </>
      )}
    </Section>
  );
}

function GroupRow({ group }: { group: GroupSummary }) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<Host[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(
        `/api/hosts/groups/members?group_id=${encodeURIComponent(group.id)}`,
        { cache: "no-store" },
      );
      const j = await r.json();
      if (!j.ok) throw new Error(j.error ?? "load failed");
      setMembers(j.items as Host[]);
      setTruncated(!!j.truncated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next && members === null) void load();
  };

  return (
    <li>
      <button
        onClick={handleToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-neutral-900/50"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {open ? (
            <ChevronDown
              className="h-4 w-4 shrink-0 text-neutral-400"
              strokeWidth={1.75}
            />
          ) : (
            <ChevronRight
              className="h-4 w-4 shrink-0 text-neutral-400"
              strokeWidth={1.75}
            />
          )}
          <span className="truncate font-medium text-neutral-100">
            {group.name}
          </span>
          {group.group_type && (
            <span className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-0.5 text-xs text-neutral-400">
              {group.group_type}
            </span>
          )}
          {members && (
            <span className="font-mono text-[11px] text-neutral-500">
              {members.length}
              {truncated ? "+" : ""} host{members.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] text-neutral-500">
                    {open && loading && "loading…"}
        </span>
      </button>

      {open && (
        <div className="border-t border-neutral-900 px-4 pb-4 pt-3">
          {error && (
            <div className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 font-mono text-xs text-red-200">
              {error}
            </div>
          )}

          {!error && members && members.length === 0 && (
            <div className="rounded-md border border-dashed border-neutral-800 bg-neutral-950/60 px-4 py-4 text-center text-sm text-neutral-500">
              No hosts in this group.
            </div>
          )}

          {!error && members && members.length > 0 && (
            <>
              {truncated && (
                <div className="mb-2 rounded-md border border-amber-900/60 bg-amber-950/30 px-3 py-1.5 text-xs text-amber-300">
                  Showing the first {members.length} hosts — this group has more.
                </div>
              )}
              <HostsTable items={members} />
            </>
          )}
        </div>
      )}
    </li>
  );
}
