"use client";

// Compact interactive agent chat for the control-center panel. A SEPARATE, small
// consumer of the same APIs the full chat uses (POST /api/chat SSE + POST
// /api/chat/approve) — deliberately NOT a refactor of the 1,818-line Chat.tsx, so
// the main surface carries no regression risk. Uses its OWN isolated sessionId so
// its turns and write-approvals never cross with the chat at `/`.

import { useEffect, useRef, useState } from "react";
import { Loader2, Square, CornerDownLeft, Wrench, X } from "lucide-react";
import { withNote, type AskContext } from "@/lib/ask";
import Announce from "../Announce";
import ApprovalSummary from "../ApprovalSummary";
import SectionedMarkdown from "../SectionedMarkdown";
import { smallButton } from "../ui";
import { PrintReportButton } from "../AgentArtifactActions";
import { parseSSE } from "../sse";

const SESSION_KEY = "eyas.control-chat.sessionId";

function makeId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `cc-${Math.abs(Date.now() ^ (performance?.now?.() ?? 0)).toString(36)}`;
}

/** A new conversation each time Eyas loads. The old one can't be shown here
 *  again, and an agent that remembers what isn't on screen is confusing. It
 *  stays in chat's conversation list. */
function newDockSession(): string {
  const id = makeId();
  try {
    window.localStorage.setItem(SESSION_KEY, id);
  } catch {
    /* private window */
  }
  return id;
}

type ToolView = {
  id: string;
  name: string;
  status: "running" | "ok" | "error" | "pending";
  input: Record<string, unknown>;
  verified?: Record<string, unknown>;
};

const asInput = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
type Msg = { id: string; role: "user" | "assistant"; text: string; tools: ToolView[] };

export function ControlChatPanel({
  initialPrompt,
  seedContext,
  ephemeral,
  embedded,
  context = null,
}: {
  initialPrompt?: string;
  /** Report/text silently prefixed to the FIRST message so the agent can answer
   *  about it. The user bubble shows only what they typed. */
  seedContext?: string;
  /** Use a fresh in-memory session (don't touch the persistent control-chat
   *  session) — so a per-report follow-up is its own thread. */
  ephemeral?: boolean;
  /** Embedded under a report (own bounded scroll, non-sticky composer) rather
   *  than owning a full-height panel with a sticky composer. */
  embedded?: boolean;
  /** What is on screen behind the panel. */
  context?: AskContext | null;
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const about = context && context.key !== dismissed ? context : null;
  const sessionRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const seededRef = useRef(false);
  const seedConsumedRef = useRef(false);

  useEffect(() => {
    sessionRef.current = ephemeral ? makeId() : newDockSession();
  }, [ephemeral]);

  useEffect(() => {
    // In the Ask panel it's the panel that scrolls, not this list.
    let el: HTMLElement | null = scrollRef.current;
    while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (el && el !== document.documentElement && el !== document.body) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // Mutate the last assistant message in place.
  const patchAssistant = (fn: (m: Msg) => Msg) => {
    setMessages((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i--) {
        if (next[i].role === "assistant") {
          next[i] = fn(next[i]);
          break;
        }
      }
      return next;
    });
  };

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setError(null);
    setInput("");
    setSaid("");
    setBusy(true);
    setMessages((prev) => [
      ...prev,
      { id: makeId(), role: "user", text: trimmed, tools: [] },
      { id: makeId(), role: "assistant", text: "", tools: [] },
    ]);

    abortRef.current = new AbortController();
    // First turn only: prefix the seeded report so the agent has context. The
    // user bubble (above) still shows just `trimmed`.
    let payloadInput = trimmed;
    if (seedContext && !seedConsumedRef.current) {
      seedConsumedRef.current = true;
      payloadInput = `Context — a report I just generated in this console:\n\n${seedContext}\n\n---\n\nMy question about it: ${trimmed}`;
    }
    // Said once per subject: after that it's part of the conversation.
    if (about && about.note !== sent) {
      payloadInput = withNote(payloadInput, about);
      setSent(about.note);
    }
    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sessionRef.current, input: payloadInput }),
        signal: abortRef.current.signal,
      });
      if (!resp.ok || !resp.body) {
        setError(await resp.text().catch(() => `HTTP ${resp.status}`));
        return;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const { events, rest } = parseSSE(buf);
        buf = rest;
        for (const ev of events) {
          if (ev.event === "text") {
            patchAssistant((m) => ({ ...m, text: m.text + ev.data }));
            continue;
          }
          let d: Record<string, unknown> = {};
          try {
            d = JSON.parse(ev.data);
          } catch {
            /* non-JSON */
          }
          switch (ev.event) {
            case "iteration_start":
              patchAssistant((m) => ({ ...m, text: "" }));
              break;
            case "tool_use":
              patchAssistant((m) => ({
                ...m,
                tools: [...m.tools, { id: String(d.id), name: String(d.name), status: "running", input: asInput(d.input) }],
              }));
              break;
            case "tool_pending_approval": {
              const waiting = {
                status: "pending" as const,
                input: asInput(d.input),
                verified: d.verified ? asInput(d.verified) : undefined,
              };
              patchAssistant((m) => ({
                ...m,
                tools: m.tools.some((t) => t.id === d.id)
                  ? m.tools.map((t) => (t.id === d.id ? { ...t, ...waiting } : t))
                  : [...m.tools, { id: String(d.id), name: String(d.name), ...waiting }],
              }));
              break;
            }
            case "tool_result":
              patchAssistant((m) => ({
                ...m,
                tools: m.tools.map((t) =>
                  t.id === d.tool_use_id ? { ...t, status: d.is_error ? "error" : "ok" } : t,
                ),
              }));
              break;
            case "tool_approval_resolved":
              patchAssistant((m) => ({
                ...m,
                tools: m.tools.map((t) =>
                  t.id === d.id ? { ...t, status: d.decision === "allow" ? "running" : "error" } : t,
                ),
              }));
              break;
            case "error":
              setError(String(d.message ?? "Something went wrong."));
              break;
            case "aidr_block":
              setError(String(d.display_message ?? "Blocked by content policy."));
              break;
          }
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSaid("The agent has finished.");
      setBusy(false);
      abortRef.current = null;
    }
  };

  const approve = async (toolUseId: string, decision: "allow" | "deny") => {
    // Optimistic: clear the pending state; the stream also emits resolved.
    patchAssistant((m) => ({
      ...m,
      tools: m.tools.map((t) =>
        t.id === toolUseId ? { ...t, status: decision === "allow" ? "running" : "error" } : t,
      ),
    }));
    try {
      await fetch("/api/chat/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toolUseId, decision, sessionId: sessionRef.current }),
      });
    } catch {
      /* the stream will time the approval out if this failed */
    }
  };

  const stop = () => abortRef.current?.abort();

  // Seed an initial prompt once (from a widget/hero hand-off).
  useEffect(() => {
    if (initialPrompt && !seededRef.current) {
      seededRef.current = true;
      // sessionRef is set in the mount effect above; defer a tick.
      setTimeout(() => void send(initialPrompt), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const pending = messages.flatMap((m) => m.tools.filter((t) => t.status === "pending"));

  return (
    <div className={embedded ? "flex flex-col" : "flex min-h-full flex-col"}>
      {/* Print / PDF toolbar — outside the print target so it's hidden in print.
          Dock only (embedded follow-ups don't need it). */}
      {!embedded && messages.length > 0 ? (
        <div className="mb-2 flex shrink-0 justify-end">
          <PrintReportButton />
        </div>
      ) : null}
      <div
        ref={scrollRef}
        data-print-target
        className={embedded ? "max-h-[22rem] space-y-3 overflow-y-auto pr-1" : "flex-1 space-y-3"}
      >
        {messages.length === 0 ? (
          <p className="text-sm text-neutral-500">
            {seedContext
              ? "Ask a follow-up about the results above. Any change still waits for your approval right here."
              : "Ask anything about your Falcon tenant. Any change waits for your approval right here."}
          </p>
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="chat-print-user max-w-[85%] rounded-lg rounded-br-sm bg-brand-900/40 px-3 py-2 text-sm text-neutral-100">
                  {m.text}
                </div>
              </div>
            ) : (
              <div key={m.id} className="space-y-2">
                {m.tools.length > 0 ? (
                  <div className="chat-print-tool space-y-1">
                    {m.tools.map((t) => (
                      <ToolLine key={t.id} tool={t} onApprove={approve} />
                    ))}
                  </div>
                ) : null}
                {m.text ? (
                  <div className="markdown text-sm">
                    <SectionedMarkdown text={m.text} />
                  </div>
                ) : null}
              </div>
            ),
          )
        )}
        {error ? (
          <div role="alert" className="rounded-md border border-red-900/70 bg-red-950/30 px-3 py-2 text-sm text-red-200">
            {error}
          </div>
        ) : null}
      </div>

      {/* Composer. Sticky to the panel's scroll container by default; embedded
          (under a report) it's a plain static block. */}
      <div
        className={
          embedded
            ? "mt-3 border-t border-neutral-800/80 pt-3"
            : "sticky -bottom-4 -mx-5 -mb-4 mt-3 border-t border-neutral-800/80 bg-neutral-950 px-5 pb-4 pt-3"
        }
      >
        {about && (
          <div className="mb-2.5">
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-neutral-700 py-0.5 pl-2.5 pr-1 text-xs text-neutral-300">
              <span className="truncate">About {about.label}</span>
              <button
                type="button"
                aria-label={`Don't include ${about.label}`}
                onClick={() => setDismissed(about.key)}
                className="rounded-full p-0.5 text-neutral-500 hover:bg-neutral-800 hover:text-neutral-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
            {!busy && about.note !== sent && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {about.questions.map((q) => (
                  <button key={q} type="button" onClick={() => void send(q)} className={smallButton}>
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <Announce text={said} />
        <Announce urgent text={pending.length > 0 ? "The agent is waiting for your approval." : ""} />
        <textarea
          data-autofocus={embedded ? undefined : ""}
          aria-label="Ask the agent"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
          rows={2}
          placeholder="Ask the agent…"
          className="w-full resize-none rounded-md border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-brand-700 focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-xs text-neutral-600">
            {pending.length > 0 ? `${pending.length} awaiting approval` : "Enter to send"}
          </span>
          <div className="flex items-center gap-2">
            {busy ? (
              <button
                type="button"
                onClick={stop}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-200 transition hover:border-amber-700 hover:text-amber-200"
              >
                <Square className="h-3 w-3" strokeWidth={2.5} fill="currentColor" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void send(input)}
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 rounded-md border border-brand-600 bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Send
                <CornerDownLeft className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolLine({
  tool,
  onApprove,
}: {
  tool: ToolView;
  onApprove: (id: string, decision: "allow" | "deny") => void;
}) {
  if (tool.status === "pending") {
    return (
      <div>
        <ApprovalSummary tool={tool} />
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-neutral-400 hover:text-neutral-200">Exact request</summary>
          <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-neutral-900/60 p-2.5 font-mono text-neutral-300">
            {JSON.stringify(tool.input, null, 2)}
          </pre>
        </details>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onApprove(tool.id, "allow")}
            className="rounded-md border border-emerald-700 bg-emerald-900/40 px-3 py-1 text-xs font-medium text-emerald-200 transition hover:bg-emerald-800/50"
          >
            Allow
          </button>
          <button
            type="button"
            onClick={() => onApprove(tool.id, "deny")}
            className="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1 text-xs font-medium text-neutral-300 transition hover:border-neutral-600 hover:text-white"
          >
            Deny
          </button>
        </div>
      </div>
    );
  }
  const tone =
    tool.status === "error"
      ? "text-red-300"
      : tool.status === "running"
        ? "text-sky-300"
        : "text-neutral-500";
  return (
    <div className="flex items-center gap-2 font-mono text-[12px] text-neutral-500">
      {tool.status === "running" ? (
        <Loader2 className={`h-3 w-3 animate-spin ${tone}`} strokeWidth={2} />
      ) : (
        <Wrench className={`h-3 w-3 ${tone}`} strokeWidth={2} />
      )}
      <span className={tone}>{tool.name}</span>
      <span className="text-neutral-600">
        {tool.status === "running" ? "running…" : tool.status === "error" ? "error" : "ok"}
      </span>
    </div>
  );
}
