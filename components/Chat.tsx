"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, PanelLeft, Plus, Send as SendIcon, ShieldAlert, ShieldCheck, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import Announce from "./Announce";
import AppShell from "./AppShell";
import ApprovalSummary from "./ApprovalSummary";
import SectionedMarkdown from "./SectionedMarkdown";
import { PrintReportButton, WebhookSendButton } from "./AgentArtifactActions";
import { PRIMER_STASH_SENTINEL, readStashedPrimer } from "./primerHandoff";
import { describePrimer } from "./primer";
import type { PrimerAction } from "./primer";
import PendingActionCard from "./PendingActionCard";
import ConversationList from "./ConversationList";
import SessionTtlPill from "./SessionTtlPill";
import { cameFrom } from "./kept";
import { parseSSE } from "./sse";

type ToolUse = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  pendingApproval?: boolean;
  decision?: "allow" | "deny" | "timeout";
  result?: { content: string; isError: boolean; durationMs?: number; summary?: string };
  /** Server-computed ground truth attached to a write approval (S4). Independent
   *  of anything the agent reported in `input` — rendered as a distinct
   *  "Verified by Eyas" block on the approval card so the operator approves on
   *  facts the model can't fabricate (containment provenance, host role). */
  verified?: Record<string, unknown>;
};

type AidrBlock = {
  phase: "input" | "output";
  display_message: string;
  policy: string | null;
  detectors: string[];
};

type AssistantTurn = {
  role: "assistant";
  text: string;
  toolUses: ToolUse[];
  done?: { iterations: number; usage?: Record<string, number>; turn_count?: number };
  error?: string;
  /** Set when the user clicked Stop or the connection was otherwise aborted.
   *  Surfaces as an amber "Stopped" badge on the assistant bubble. */
  cancelled?: boolean;
  /** True after a tool call closes a text segment; the next text delta
   *  inserts a paragraph break before appending. Cleared once consumed. */
  awaitingTextBreak?: boolean;
  /** Populated when CrowdStrike AIDR blocks the turn. Input blocks fire
   *  before any LLM call; output blocks fire after the assistant finishes
   *  generating but BEFORE the transcript is saved (the blocked content is
   *  dropped, not persisted). The bubble renders as a shield card. */
  aidrBlock?: AidrBlock;
  /** Surface-only warning when the AIDR transport itself failed and the
   *  guardrail couldn't run. Chat proceeds unguarded for the turn. */
  aidrUnavailable?: { phase: "input" | "output"; message: string };
  /** Surface-only warning when an IR audit write (kickoff record or per-turn
   *  append) failed. The IR workflow keeps running (fail-open on the workflow),
   *  but the operator is told this turn may not be captured in the audit record
   *  (fail-visible on the audit). Mirrors aidrUnavailable. */
  irAuditUnavailable?: { phase: string; message: string };
};

type UserTurn = {
  role: "user";
  text: string;
};

type Turn = UserTurn | AssistantTurn;


const SESSION_STORAGE_KEY = "falcon-mcp-console.sessionId";

function newSessionId(): string {
  // crypto.randomUUID() is secure-context only (HTTPS or localhost).
  // Fall back to a manual UUID v4 from getRandomValues for HTTP-over-LAN dev access.
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function writeStoredSessionId(id: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, id);
  } catch {
    // localStorage unavailable (private mode, quota, etc.) — silently skip
  }
}

export default function Chat() {
  const router = useRouter();
  // Deferred to a useEffect so SSR doesn't bake in a random UUID that the
  // client would then disagree with on hydration. Empty string until mount;
  // Send button is disabled while empty.
  const [sessionId, setSessionId] = useState<string>("");
  const [turns, setTurns] = useState<Turn[]>([]);
  // Active session's expiresAt drives the header TTL pill. Refreshed when
  // the user resumes a conversation and bumped to TTL_MS-from-now after
  // each send (matches the rolling-TTL contract). 0 = no expiry to show.
  const [activeExpiresAt, setActiveExpiresAt] = useState<number>(0);
  // Bumped after every successful send so ConversationList re-fetches and
  // the active row's turn count + lastTouched move in real time.
  const [sessionListTick, setSessionListTick] = useState(0);
  const [railOpen, setRailOpen] = useState(false);
  const [input, setInput] = useState("");
  // A button hand-off lands here as a confirmation card above the composer.
  // Nothing runs until the operator clicks Start; the precise instruction is
  // preserved in the action for transparency + the actual agent turn.
  const [pending, setPending] = useState<PrimerAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [activity, setActivity] = useState<{
    phase: "starting" | "thinking" | "running-tool";
    toolName?: string;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);

  // Auto-grow the chat input as the user types or pastes, up to 240px.
  // Resets to a single-line height when input is cleared.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [input]);

  // Always start a fresh session on mount. Navigating back to /chat from
  // elsewhere in the console should land on a blank chat — prior
  // conversations are still resumable via an explicit click in the rail.
  // localStorage still gets written so the approval-resolve flow (which
  // reads it directly) sees the current id.
  useEffect(() => {
    const id = newSessionId();
    writeStoredSessionId(id);
    setSessionId(id);
  }, []);

  // Turn a ?primer=… hand-off into a confirmation card on first mount, then
  // strip the param so a reload doesn't re-prime. The card shows a plain-English
  // summary of what the action does; the precise agent instruction rides along
  // behind a disclosure. Nothing runs until the operator clicks Start.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const primerParam = params.get("primer");
    if (!primerParam) return;
    const primer = primerParam === PRIMER_STASH_SENTINEL
      ? readStashedPrimer()
      : primerParam;
    params.delete("primer");
    const qs = params.toString();
    const newUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
    window.history.replaceState(null, "", newUrl);
    if (!primer) return;
    setPending(describePrimer(primer));
  }, []);

  useEffect(() => {
    if (turns.length === 0) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns]);

  // "New chat" semantics with conversation history: start a fresh session
  // and leave the old one resumable from the rail. Distinct from explicit
  // delete (per-row trash button in ConversationList).
  const reset = useCallback(async () => {
    const fresh = newSessionId();
    writeStoredSessionId(fresh);
    setSessionId(fresh);
    setTurns([]);
    setInput("");
    setActiveExpiresAt(0);
    setSessionListTick((t) => t + 1);
  }, []);

  // Switch the active conversation. Fetches the flattened Turn[] from the
  // server, rewrites localStorage, and re-renders. A no-op if the target
  // is already active.
  const resume = useCallback(
    async (id: string) => {
      if (busy) return;
      if (id === sessionId) return;
      try {
        const r = await fetch(`/api/chat/sessions/${encodeURIComponent(id)}`);
        if (!r.ok) return;
        const j = (await r.json()) as {
          ok: boolean;
          session?: { expiresAt: number };
          turns?: Turn[];
        };
        if (!j.ok || !j.turns) return;
        writeStoredSessionId(id);
        setSessionId(id);
        setTurns(j.turns);
        setActiveExpiresAt(j.session?.expiresAt ?? 0);
        setInput("");
      } catch {
        /* silent — rail row stays clickable for retry */
      }
    },
    [busy, sessionId],
  );

  const exportConversation = useCallback(() => {
    if (turns.length === 0) return;
    const lines: string[] = [
      `# Eyas · conversation export`,
      ``,
      `_Agentic console for CrowdStrike Falcon. Data sourced from CrowdStrike Falcon. Not an official CrowdStrike product._`,
      ``,
      `_Exported ${new Date().toISOString()} · session ${sessionId.slice(0, 8)}_`,
      ``,
    ];
    for (const t of turns) {
      if (t.role === "user") {
        lines.push(`## You`, ``, t.text, ``);
      } else {
        lines.push(`## Assistant`, ``);
        for (const tu of t.toolUses) {
          const status = !tu.result
            ? "no result"
            : tu.result.isError
              ? "ERROR"
              : "ok";
          lines.push(
            `<details><summary><code>${tu.name}</code> · ${status}</summary>`,
            ``,
            "**Input:**",
            "```json",
            JSON.stringify(tu.input, null, 2),
            "```",
          );
          if (tu.result) {
            lines.push(
              `**${tu.result.isError ? "Error" : "Result"}:**`,
              "```",
              tu.result.content.slice(0, 4000) +
                (tu.result.content.length > 4000 ? "\n…[truncated]" : ""),
              "```",
            );
          }
          lines.push(`</details>`, ``);
        }
        if (t.text) lines.push(t.text, ``);
        if (t.error) lines.push(`> Error: ${t.error}`, ``);
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `eyas-chat-${sessionId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [turns, sessionId]);

  const sendText = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || busy || !sessionId) return;

    setInput("");
    setPending(null);
    setSaid("");
    setBusy(true);
    setActivity({ phase: "starting" });
    cancelledRef.current = false;
    abortRef.current = new AbortController();
    const toolStartTimes = new Map<string, number>();

    const userTurn: UserTurn = { role: "user", text };
    const assistantTurn: AssistantTurn = { role: "assistant", text: "", toolUses: [] };
    setTurns((prev) => [...prev, userTurn, assistantTurn]);

    const updateAssistant = (mut: (t: AssistantTurn) => void) => {
      setTurns((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last && last.role === "assistant") {
          const updated: AssistantTurn = { ...last, toolUses: [...last.toolUses] };
          mut(updated);
          next[next.length - 1] = updated;
        }
        return next;
      });
    };

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, input: text }),
        signal: abortRef.current.signal,
      });

      if (!resp.ok || !resp.body) {
        const errText = await resp.text().catch(() => `HTTP ${resp.status}`);
        updateAssistant((t) => {
          t.error = errText;
        });
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSSE(buffer);
        buffer = rest;
        for (const ev of events) {
          let data: unknown = ev.data;
          if (ev.event !== "text") {
            try {
              data = JSON.parse(ev.data);
            } catch {
              // keep as string
            }
          }

          switch (ev.event) {
            case "ready":
              setActivity({ phase: "thinking" });
              break;
            case "iteration_start":
              setActivity({ phase: "thinking" });
              break;
            case "text": {
              const delta = ev.data;
              setActivity({ phase: "thinking" });
              updateAssistant((t) => {
                // Ensure a paragraph break between text segments that
                // bracket a tool call. Without this, Claude's pre-tool
                // narration ("Okay, now looking at this.") concatenates
                // straight into the post-tool continuation ("Found it.")
                // because deltas are appended raw.
                if (t.awaitingTextBreak && delta.trimStart().length > 0) {
                  if (t.text && !/\n\n$/.test(t.text)) {
                    t.text = t.text.replace(/\s+$/, "") + "\n\n";
                  }
                  t.awaitingTextBreak = false;
                }
                t.text += delta;
              });
              break;
            }
            case "tool_use": {
              const d = data as ToolUse;
              toolStartTimes.set(d.id, Date.now());
              setActivity({ phase: "running-tool", toolName: d.name });
              updateAssistant((t) => {
                t.toolUses.push({ id: d.id, name: d.name, input: d.input });
                // After a tool call, the next text delta should start a
                // fresh paragraph rather than continuing the previous one.
                t.awaitingTextBreak = true;
              });
              break;
            }
            case "tool_result": {
              const d = data as {
                tool_use_id: string;
                content: string;
                is_error: boolean;
                duration_ms?: number;
                summary?: string;
              };
              const startedAt = toolStartTimes.get(d.tool_use_id);
              const fallbackDuration =
                startedAt !== undefined ? Date.now() - startedAt : undefined;
              const durationMs = d.duration_ms ?? fallbackDuration;
              toolStartTimes.delete(d.tool_use_id);
              updateAssistant((t) => {
                const tu = t.toolUses.find((x) => x.id === d.tool_use_id);
                if (tu) {
                  tu.result = {
                    content: d.content,
                    isError: d.is_error,
                    durationMs,
                    summary: d.summary,
                  };
                  tu.pendingApproval = false;
                }
              });
              break;
            }
            case "tool_pending_approval": {
              const d = data as ToolUse;
              setActivity({ phase: "thinking" });
              updateAssistant((t) => {
                const existing = t.toolUses.find((x) => x.id === d.id);
                if (existing) {
                  existing.pendingApproval = true;
                  if (d.verified) existing.verified = d.verified;
                } else
                  t.toolUses.push({
                    id: d.id,
                    name: d.name,
                    input: d.input,
                    pendingApproval: true,
                    verified: d.verified,
                  });
              });
              break;
            }
            case "tool_approval_resolved": {
              const d = data as { id: string; decision: "allow" | "deny" | "timeout" };
              if (d.decision === "allow") {
                // Reset the start time so the duration excludes user think time.
                toolStartTimes.set(d.id, Date.now());
              }
              updateAssistant((t) => {
                const tu = t.toolUses.find((x) => x.id === d.id);
                if (tu) {
                  tu.pendingApproval = false;
                  tu.decision = d.decision;
                }
              });
              break;
            }
            case "done": {
              const d = data as AssistantTurn["done"];
              updateAssistant((t) => {
                t.done = d;
              });
              break;
            }
            case "session_state": {
              const d = data as { expiresAt?: number };
              if (typeof d?.expiresAt === "number") setActiveExpiresAt(d.expiresAt);
              break;
            }
            case "cancelled": {
              const d = data as AssistantTurn["done"];
              updateAssistant((t) => {
                t.done = d;
                t.cancelled = true;
              });
              break;
            }
            case "error": {
              const d = data as { message: string };
              updateAssistant((t) => {
                t.error = d.message;
              });
              break;
            }
            case "aidr_block": {
              const d = data as AidrBlock;
              updateAssistant((t) => {
                t.aidrBlock = d;
                if (d.phase === "output") {
                  // Drop any streamed text — the saved transcript also
                  // omits it. The block bubble replaces the response.
                  t.text = "";
                }
              });
              break;
            }
            case "aidr_unavailable": {
              const d = data as { phase: "input" | "output"; message: string };
              updateAssistant((t) => {
                t.aidrUnavailable = d;
              });
              break;
            }
            case "ir_audit_unavailable": {
              const d = data as { phase: string; message: string };
              updateAssistant((t) => {
                t.irAuditUnavailable = d;
              });
              break;
            }
          }
        }
      }
    } catch (err) {
      // User-initiated cancel surfaces as a fetch AbortError. The server
      // has already emitted the `cancelled` SSE event (or never had a
      // chance to). Either way, don't render it as an assistant error.
      if (
        cancelledRef.current ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        updateAssistant((t) => {
          t.cancelled = true;
        });
      } else {
        updateAssistant((t) => {
          t.error = err instanceof Error ? err.message : String(err);
        });
      }
    } finally {
      abortRef.current = null;
      setSaid("The agent has finished.");
      setBusy(false);
      setActivity(null);
      // Server emits `session_state` after each turn with the freshly-rolled
      // expiresAt — see the switch handler. We also bump the rail tick here
      // so the active row floats to top regardless of whether the SSE event
      // landed (abort / network glitch).
      setSessionListTick((t) => t + 1);
    }
  }, [busy, sessionId]);

  const send = useCallback(() => sendText(input), [sendText, input]);
  const waiting = turns.some((t) => t.role === "assistant" && t.toolUses.some((u) => u.pendingApproval));

  const stop = useCallback(() => {
    if (!abortRef.current) return;
    cancelledRef.current = true;
    abortRef.current.abort();
  }, []);

  return (
    <AppShell
      title="Chat"
      fullBleed
      right={
        <>
          {activeExpiresAt > 0 && turns.length > 0 && (
            <SessionTtlPill expiresAt={activeExpiresAt} variant="header" />
          )}
          <button
            onClick={exportConversation}
            disabled={turns.length === 0}
            title="Download chat as markdown"
            className="hidden h-9 items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-950/40 px-3 text-[13px] text-neutral-400 transition-[border-color,background-color,color] duration-150 hover:border-neutral-600 hover:bg-neutral-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 sm:flex"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={2} />
            Export
          </button>
          <button
            onClick={reset}
            disabled={busy || (turns.length === 0 && !sessionId)}
            className="flex h-9 items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-950/40 px-3 text-[13px] text-neutral-400 transition-[border-color,background-color,color] duration-150 hover:border-neutral-600 hover:bg-neutral-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span className="hidden sm:inline">New chat</span>
          </button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1">
      <ConversationList
        activeSessionId={sessionId}
        onResume={resume}
        onNewChat={reset}
        refreshTick={sessionListTick}
        open={railOpen}
        onClose={() => setRailOpen(false)}
      />
      <div className="flex min-h-0 flex-1 flex-col">

      {/* Gemini-style panel toggle, anchored top-left where the drawer pops
          out from. Hidden behind the overlay while the drawer is open. */}
      <div className="flex items-center px-3 pt-3">
        <button
          type="button"
          onClick={() => setRailOpen(true)}
          title="Show conversations"
          aria-label="Show conversations"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-neutral-800 bg-neutral-950/40 text-neutral-400 transition-[border-color,background-color,color] duration-150 hover:border-neutral-600 hover:bg-neutral-900 hover:text-neutral-50"
        >
          <PanelLeft className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      <Announce text={said} />
      <Announce urgent text={waiting ? "The agent is waiting for your approval." : ""} />
      <div ref={scrollRef} data-main="" className="flex-1 overflow-y-auto px-6 pb-6 pt-3">
        <div className="mx-auto max-w-3xl space-y-6">
          <AidrStatusBanner />
          {turns.length === 0 && <EmptyState onPick={(p) => setInput(p)} />}
          {turns.map((turn, i) =>
            turn.role === "user" ? (
              <UserBubble key={i} text={turn.text} />
            ) : (
              <AssistantBubble key={i} turn={turn} />
            ),
          )}
        </div>
      </div>

      {activity && (
        <div className="relative border-t border-neutral-800 px-6 py-2.5">
          <div className="mx-auto flex max-w-3xl items-center gap-2.5 text-sm text-neutral-200">
            <span className="live-dot" />
            <span className="text-[13px] text-neutral-400">
              agent //
            </span>
            <span className="flex-1 font-medium">
              {activity.phase === "starting"
                ? "Connecting to Falcon…"
                : activity.phase === "running-tool"
                  ? <>Running tool: <span className="font-mono text-neutral-200">{activity.toolName}</span></>
                  : "Eyas is thinking…"}
            </span>
            <button
              type="button"
              onClick={stop}
              title="Stop this run"
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-200 transition-colors hover:border-amber-700 hover:bg-amber-950/40 hover:text-amber-200"
            >
              <Square className="h-3 w-3" strokeWidth={2.5} fill="currentColor" />
              Stop
            </button>
          </div>
          <div className="activity-bar absolute inset-x-0 bottom-0" />
        </div>
      )}

      {pending && !busy && (
        <div className="border-t border-neutral-800 bg-neutral-950 px-6 pt-4">
          <PendingActionCard
            action={pending}
            busy={busy}
            onStart={() => sendText(pending.instruction)}
            onCancel={() => {
              setPending(null);
              // Nothing was started, so go back to the row it came from.
              if (turns.length === 0 && cameFrom()) router.back();
            }}
            onEdit={() => {
              setInput(pending.instruction);
              setPending(null);
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
          />
        </div>
      )}

      <div className="border-t border-neutral-800 px-6 py-4">
        <div className="mx-auto flex max-w-3xl gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Eyas…"
            className="max-h-[240px] min-h-[48px] flex-1 resize-none overflow-y-auto rounded-md border border-neutral-800 bg-neutral-950 px-3.5 py-2.5 text-base text-neutral-100 placeholder:text-neutral-600 focus:border-brand-700 focus:outline-none focus:ring-1 focus:ring-brand-700/40"
            rows={1}
            aria-label="Message"
          />
          <button
            onClick={send}
            disabled={busy || !input.trim() || !sessionId}
            className="flex items-center gap-1.5 rounded-md bg-brand-600 px-5 py-2.5 text-[13px] font-medium text-white transition-[background-color,box-shadow] duration-150 hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-neutral-900 disabled:text-neutral-600"
          >
            {busy ? (
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-current" />
            ) : (
              <SendIcon className="h-3.5 w-3.5" strokeWidth={2.5} />
            )}
            Send
          </button>
        </div>
      </div>
      </div>
      </div>
    </AppShell>
  );
}

const STARTER_PROMPTS: string[] = [
  "List hosts with an open Critical vulnerability and a detection in the last 7 days.",
  "Summarize this week's detections by tactic and host.",
  "Run the agentic IR workflow on <HOSTNAME>.",
];

function EmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="font-mono text-[13px] leading-relaxed text-neutral-400">
      <div className="text-neutral-500">
        <span className="text-neutral-500">$</span> agent --ready
      </div>
      <p className="mt-3 max-w-2xl text-neutral-300">
        Conversational access to your Falcon tenant. Ask across detections,
        hosts, vulnerabilities, intel, and the rest. Write actions are gated —
        you approve each one before it runs.
      </p>
      <div className="mt-6 space-y-1">
        {STARTER_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPick(p)}
            className="block w-full text-left text-neutral-500 transition-colors hover:text-neutral-50"
          >
            <span className="text-neutral-700">›</span> {p}
          </button>
        ))}
      </div>
    </div>
  );
}

// Top-of-chat banner shown when CrowdStrike AIDR is not configured for
// the active environment. Dismissible per browser session — operators who
// have decided to run without AIDR shouldn't be re-nagged on every reload.
// Re-appears if they switch to a differently-configured env later.
function AidrStatusBanner() {
  const [show, setShow] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem("falcon-mcp-console.aidrBannerDismissed"));
    } catch {
      /* ignore */
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/environments", { cache: "no-store" });
        const j = (await r.json()) as {
          ok: boolean;
          active_id: string;
          environments: Array<{ id: string; aidr_token_set: boolean }>;
        };
        if (cancelled) return;
        if (j.ok) {
          const active = j.environments.find((e) => e.id === j.active_id);
          setShow(!!active && !active.aidr_token_set);
        }
      } catch {
        /* ignore — banner is best-effort */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!show || dismissed === "1") return null;
  return (
    <div className="flex items-start gap-3 rounded-md border border-neutral-800 bg-neutral-950 px-4 py-3 text-sm text-neutral-300">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500" strokeWidth={1.75} />
      <div className="flex-1">
        Chats here aren&apos;t checked for prompt injection or sensitive data. Turn on CrowdStrike AIDR in{" "}
        <a href="/config" className="text-neutral-100 underline underline-offset-2">
          Settings
        </a>
        .
      </div>
      <button
        type="button"
        onClick={() => {
          try {
            sessionStorage.setItem("falcon-mcp-console.aidrBannerDismissed", "1");
          } catch {
            /* ignore */
          }
          setDismissed("1");
        }}
        className="text-xs text-neutral-500 hover:text-neutral-300"
      >
        Dismiss
      </button>
    </div>
  );
}

// Rendered in place of (or alongside) the assistant text when CrowdStrike
// AIDR blocks the turn. Visually heavier than a regular error — the
// security signal is the point. Detector chips give the operator a hint
// of which category fired without surfacing the full payload.
function AidrBlockBubble({ block }: { block: AidrBlock }) {
  const phaseLabel =
    block.phase === "input" ? "Prompt blocked" : "Response blocked";
  return (
    <div className="rounded-lg border border-red-800/40 bg-red-950/30 px-5 py-4">
      <div className="flex items-start gap-3">
        <ShieldAlert
          className="mt-0.5 h-5 w-5 shrink-0 text-red-300"
          strokeWidth={1.75}
        />
        <div className="flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-neutral-400">
              {phaseLabel}
            </span>
            <span className="text-xs text-neutral-500">
              CrowdStrike AIDR
            </span>
            {block.policy && (
              <span className="rounded border border-neutral-800 bg-neutral-950 px-2 py-0.5 font-mono text-[11px] text-neutral-400">
                {block.policy}
              </span>
            )}
          </div>
          <p className="text-[15px] leading-relaxed text-neutral-100">
            {block.display_message}
          </p>
          {block.detectors.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {block.detectors.map((d) => (
                <span
                  key={d}
                  className="rounded border border-red-800/30 bg-red-950/40 px-2 py-0.5 text-xs text-red-300"
                >
                  {d.replace(/_/g, " ")}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  // Recognized button hand-offs render as their plain-English summary with the
  // precise agent instruction tucked behind a disclosure — so the transcript
  // stays readable (and survives resume, since the summary is derived from the
  // instruction). Free-typed messages render verbatim.
  const action = describePrimer(text);
  const [showDetails, setShowDetails] = useState(false);

  if (!action.matched) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-lg border border-brand-900/60 bg-brand-900/30 px-4 py-2.5 text-[15px] leading-relaxed text-white">
          {text}
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-end">
      <div className="max-w-[80%] rounded-lg border border-brand-900/60 bg-brand-900/30 px-4 py-2.5 text-white">
        <div className="text-[15px] font-medium leading-snug">{action.title}</div>
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          aria-expanded={showDetails}
          className="mt-1 text-xs text-red-300 transition hover:text-white"
        >
          {showDetails ? "Hide instructions" : "Show instructions"}
        </button>
        {showDetails && (
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-brand-900/50 bg-neutral-950/60 p-2.5 font-mono text-[11px] leading-relaxed text-neutral-300">
            {action.instruction}
          </pre>
        )}
      </div>
    </div>
  );
}

function AssistantBubble({ turn }: { turn: AssistantTurn }) {
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const toolRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Auto-collapse the tool list once the turn is done, like AgentRun does on
  // /investigate/etc. Any pending-approval tool keeps the list expanded —
  // the user has to be able to see and act on the gate.
  const hasPendingApproval = turn.toolUses.some((t) => t.pendingApproval);
  const [toolsCollapsed, setToolsCollapsed] = useState(false);
  useEffect(() => {
    if (turn.done && !hasPendingApproval) setToolsCollapsed(true);
  }, [turn.done, hasPendingApproval]);

  // When a tool transitions to pending-approval, scroll the approval card
  // into view. Without this the gate can land off-screen above the viewport
  // when the assistant's prose has already pushed the page down.
  const scrolledPendingIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const pending = turn.toolUses.find(
      (t) => t.pendingApproval && !scrolledPendingIds.current.has(t.id),
    );
    if (!pending) return;
    scrolledPendingIds.current.add(pending.id);
    setToolsCollapsed(false);
    requestAnimationFrame(() => {
      const el = toolRefs.current.get(pending.id);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [turn.toolUses]);

  const onCitationClick = useCallback(
    (n: number) => {
      const tu = turn.toolUses[n - 1];
      if (!tu) return;
      setToolsCollapsed(false);
      setHighlighted(tu.id);
      requestAnimationFrame(() => {
        const el = toolRefs.current.get(tu.id);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      setTimeout(
        () => setHighlighted((id) => (id === tu.id ? null : id)),
        1600,
      );
    },
    [turn.toolUses],
  );

  return (
    <div className="space-y-2">
      {turn.toolUses.length > 0 && toolsCollapsed && !hasPendingApproval ? (
        <button
          type="button"
          onClick={() => setToolsCollapsed(false)}
          className="flex w-full items-center justify-between gap-2 border border-neutral-800 bg-neutral-950 px-3.5 py-2.5 text-left font-mono text-[15px] text-neutral-400 transition-colors hover:border-neutral-700 hover:bg-neutral-900 hover:text-neutral-200"
        >
          <span className="flex items-center gap-2">
            <span className="text-neutral-500">▶</span>
            <span className="font-semibold text-neutral-300">
              {turn.toolUses.length} tool call{turn.toolUses.length === 1 ? "" : "s"}
            </span>
            <span className="hidden text-xs text-neutral-500 sm:inline">
              ({turn.toolUses.map((t) => t.name).join(" · ")})
            </span>
          </span>
          <span className="text-xs text-neutral-500">
            show
          </span>
        </button>
      ) : (
        <>
          {turn.toolUses.length > 1 && turn.done && !hasPendingApproval && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setToolsCollapsed(true)}
                className="text-xs text-neutral-500 hover:text-neutral-300"
              >
                hide tool calls
              </button>
            </div>
          )}
          {turn.toolUses.map((tu, i) => (
            <ToolCall
              key={tu.id}
              tool={tu}
              index={i + 1}
              highlighted={highlighted === tu.id}
              registerRef={(el) => {
                if (el) toolRefs.current.set(tu.id, el);
                else toolRefs.current.delete(tu.id);
              }}
            />
          ))}
        </>
      )}
      {/* Approval-needed prompts render their own buttons inside ToolCall */}
      {turn.text && (
        <div data-print-target className="border border-neutral-800 bg-neutral-950 px-5 py-4">
          <div className="print-masthead hidden print:flex print:items-center print:justify-between print:border-b print:border-black/20 print:pb-3 print:mb-5">
            <div className="flex flex-col text-left">
              <span className="text-[14px] font-extrabold text-neutral-900">
                Eyas
              </span>
              <span className="text-xs text-neutral-500">
                Agentic console for CrowdStrike Falcon
              </span>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right text-xs text-neutral-600">
                <div>Data sourced from CrowdStrike Falcon</div>
                <div>Not an official CrowdStrike product</div>
              </div>
            </div>
          </div>
          <div className="markdown">
            <SectionedMarkdown
              text={turn.text}
              linkEntities
              pComponent={({ children }) => renderCitations(children, onCitationClick)}
              liComponent={({ children }) => renderCitations(children, onCitationClick)}
              tdComponent={({ children }) => renderCitations(children, onCitationClick)}
            />
          </div>
        </div>
      )}
      {turn.aidrBlock && <AidrBlockBubble block={turn.aidrBlock} />}
      {turn.aidrUnavailable && !turn.aidrBlock && (
        <div className="rounded-lg border border-amber-900/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
          CrowdStrike AIDR didn&apos;t respond for the {turn.aidrUnavailable.phase} scan; this turn ran without it.{" "}
          <span className="text-amber-300/70 font-mono text-xs">({turn.aidrUnavailable.message})</span>
        </div>
      )}
      {turn.irAuditUnavailable && (
        <div className="rounded-lg border border-amber-900/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
          This response went through, but it may not have been saved to the response record for this host. The
          investigation is still running normally.{" "}
          <span className="text-amber-300/70 font-mono text-xs">({turn.irAuditUnavailable.message})</span>
        </div>
      )}
      {turn.error && (
        <div className="rounded-lg border border-red-900 bg-red-950/40 px-4 py-3 text-base text-red-200">
          Error: {turn.error}
        </div>
      )}
      {turn.cancelled && !turn.error && (
        <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-900/60 bg-amber-950/30 px-2.5 py-1 text-xs font-semibold text-amber-200">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />
          Stopped
        </div>
      )}
      {turn.done && turn.text && (
        <div className="flex flex-wrap items-center gap-2">
          <PrintReportButton />
          <WebhookSendButton
            markdown={turn.text}
            title={`Chat — ${new Date().toISOString().slice(0, 10)}`}
            source="chat"
          />
        </div>
      )}
      {turn.done && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
          <span className="inline-flex items-center gap-1.5 border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-[13px]">
            <span className="font-semibold tabular-nums text-neutral-200">{turn.done.iterations}</span>
            <span className="text-neutral-500">
              iter{turn.done.iterations === 1 ? "" : "s"}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-[13px]">
            <span className="font-semibold tabular-nums text-neutral-200">{turn.toolUses.length}</span>
            <span className="text-neutral-500">
              tool{turn.toolUses.length === 1 ? "" : "s"}
            </span>
          </span>
          {turn.done.usage && (
            <span className="text-[13px] tabular-nums text-neutral-500">
              {turn.done.usage.input_tokens?.toLocaleString()} in ·{" "}
              {turn.done.usage.output_tokens?.toLocaleString()} out
            </span>
          )}
        </div>
      )}
      {!turn.text && !turn.error && !turn.done && turn.toolUses.length === 0 && (
        <div className="text-base text-neutral-500">…</div>
      )}
    </div>
  );
}

/** Walk a React children tree and replace [N] markers in text nodes with
 *  clickable citation badges that reference numbered tool calls. */
function renderCitations(
  children: React.ReactNode,
  onClick: (n: number) => void,
): React.ReactNode {
  if (typeof children === "string") {
    const parts: React.ReactNode[] = [];
    const re = /\[(\d{1,3})\]/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(children)) !== null) {
      if (m.index > last) parts.push(children.slice(last, m.index));
      const n = parseInt(m[1], 10);
      parts.push(
        <button
          key={`${m.index}-${n}`}
          type="button"
          onClick={() => onClick(n)}
          className="citation"
          aria-label={`Source ${n}`}
        >
          {n}
        </button>,
      );
      last = m.index + m[0].length;
    }
    if (last < children.length) parts.push(children.slice(last));
    return parts.length === 1 && typeof parts[0] === "string" ? parts[0] : parts;
  }
  if (Array.isArray(children)) {
    return children.map((c, i) => (
      <span key={i}>{renderCitations(c, onClick)}</span>
    ));
  }
  return children;
}

function ToolCall({
  tool,
  index,
  highlighted,
  registerRef,
}: {
  tool: ToolUse;
  index?: number;
  highlighted?: boolean;
  registerRef?: (el: HTMLDivElement | null) => void;
}) {
  const status = tool.pendingApproval
    ? "pending"
    : !tool.result
      ? "running"
      : tool.decision === "deny"
        ? "denied"
        : tool.decision === "timeout"
          ? "timeout"
          : tool.result.isError
            ? "error"
            : "ok";

  // Pending-approval prompts auto-expand so the user can read inputs.
  const [open, setOpen] = useState<boolean>(status === "pending");
  useEffect(() => {
    if (status === "pending") setOpen(true);
  }, [status]);

  const tone =
    status === "pending"
      ? "border-amber-700 bg-amber-950/30 text-amber-200"
      : status === "running"
        ? "border-sky-900 bg-sky-950/40 text-sky-300"
        : status === "error" || status === "denied" || status === "timeout"
          ? "border-red-900 bg-red-950/30 text-red-300"
          : "border-neutral-800 bg-neutral-950 text-neutral-400";

  const statusLabel =
    status === "pending"
      ? "approval needed"
      : status === "running"
        ? "running…"
        : status === "denied"
          ? "denied"
          : status === "timeout"
            ? "approval expired"
            : status === "error"
              ? "error"
              : "ok";

  const durationLabel =
    tool.result?.durationMs !== undefined
      ? tool.result.durationMs < 1000
        ? `${tool.result.durationMs} ms`
        : `${(tool.result.durationMs / 1000).toFixed(2)} s`
      : null;

  const ringClass = highlighted
    ? "ring-2 ring-brand-500 ring-offset-2 ring-offset-black"
    : "";

  return (
    <div
      ref={registerRef}
      className={`border ${tone} font-mono text-[15px] transition-shadow ${ringClass}`}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {index !== undefined && (
            <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center bg-neutral-900 px-1.5 text-xs font-medium text-neutral-300">
              {index}
            </span>
          )}
          <span className="text-neutral-500">{open ? "▼" : "▶"}</span>
          <span className="font-semibold">{tool.name}</span>
          {Object.keys(tool.input).length > 0 && (
            <span className="ml-1 text-neutral-500">
              ({Object.keys(tool.input).join(", ")})
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs font-semibold">
          {durationLabel && (
            <span className="font-mono text-[12px] font-medium normal-case tracking-normal text-neutral-500">
              {durationLabel}
            </span>
          )}
          <span>{statusLabel}</span>
        </span>
      </button>
      {tool.result?.summary && (
        <div className="border-t border-current/15 px-3.5 py-1.5 text-[12px] font-medium normal-case tracking-normal text-neutral-300">
          <span className="mr-2 text-neutral-500">↳</span>
          {tool.result.summary}
        </div>
      )}
      {open && (
        <div className="space-y-2.5 border-t border-current/20 px-3.5 py-3">
          {status === "pending" && <ApprovalSummary tool={tool} />}
          <div>
            <div className="mb-1 text-xs font-semibold opacity-70">input</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words text-[13px] text-neutral-200">
              {JSON.stringify(tool.input, null, 2)}
            </pre>
          </div>
          {status === "pending" && <ApprovalButtons toolUseId={tool.id} />}
          {tool.result && (
            <div>
              <div className="mb-1 text-xs font-semibold opacity-70">
                {tool.result.isError ? "error" : "result"}
              </div>
              <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words text-[13px] text-neutral-200">
                {tool.result.content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ApprovalButtons({ toolUseId }: { toolUseId: string }) {
  const [submitting, setSubmitting] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "allow" | "deny") => {
    if (submitting) return;
    setSubmitting(decision);
    setError(null);
    try {
      // Server requires sessionId to match the pending approval's session —
      // prevents another tab (or any same-origin script) from resolving an
      // approval that belongs to a different chat session.
      const sessionId =
        typeof window !== "undefined"
          ? window.localStorage.getItem(SESSION_STORAGE_KEY) ?? ""
          : "";
      const res = await fetch("/api/chat/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toolUseId, decision, sessionId }),
      });
      // A failed resolve returns a non-2xx (403 session mismatch / 400 bad
      // request) OR a 200 with { ok:false, found:false } (the pending entry
      // already expired/resolved). fetch does NOT throw on either, so without
      // this check `submitting` would stay latched and the button bricks —
      // exactly the multi-tab case where a second tab clobbered the stored
      // sessionId. Reset so the operator can retry, and tell them why.
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; found?: boolean; error?: string }
        | null;
      if (!res.ok || !data?.ok) {
        const mismatch = res.status === 403 || data?.error === "session_mismatch";
        setError(
          mismatch
            ? "This approval belongs to another tab. Resolve it from the tab that started the turn."
            : "Couldn't submit — the approval may have expired. Try again or resend.",
        );
        setSubmitting(null);
      }
    } catch {
      setError("Network error — try again.");
      setSubmitting(null);
    }
  };

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex gap-2">
        <button
          onClick={() => decide("allow")}
          disabled={submitting !== null}
          className="rounded-md bg-amber-500 px-3.5 py-1.5 text-sm font-semibold text-black hover:bg-amber-400 disabled:opacity-50"
        >
          {submitting === "allow" ? "Approving…" : "Approve"}
        </button>
        <button
          onClick={() => decide("deny")}
          disabled={submitting !== null}
          className="rounded-md border border-neutral-700 bg-neutral-900 px-3.5 py-1.5 text-sm font-semibold text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"
        >
          {submitting === "deny" ? "Denying…" : "Deny"}
        </button>
      </div>
      {error && <p className="text-xs text-amber-400/90">{error}</p>}
    </div>
  );
}
