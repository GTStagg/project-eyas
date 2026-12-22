"use client";

// Generic interactive capability panel: an input (or one-click "instant" run) +
// the embeddable AgentRun streaming into the panel, configured by an entry in
// AGENT_TOOLS.

import { useRef, useState, type ReactNode } from "react";
import { CornerDownLeft, RotateCw, MessagesSquare } from "lucide-react";
import AgentRun, { type AgentRunHandle } from "../AgentRun";
import { ControlChatPanel } from "./ControlChatPanel";

export type AgentToolConfig = {
  endpoint: string;
  webhookTitle: string;
  webhookSource: string;
  hint?: ReactNode;
  // Input mode: prompt the operator, then translate the text to a request body.
  // Return an { error } to reject invalid input before firing the agent.
  input?: {
    placeholder: string;
    rows?: number;
    submitLabel?: string;
    buildBody: (value: string) => Record<string, unknown> | { error: string };
  };
  // Instant mode (no input): auto-run on open with this fixed body.
  instant?: { body?: Record<string, unknown> };
};

export function AgentToolPanel({ tool }: { tool: AgentToolConfig }) {
  const ref = useRef<AgentRunHandle>(null);
  const [input, setInput] = useState("");
  const [body, setBody] = useState<Record<string, unknown>>(tool.instant?.body ?? {});
  const [err, setErr] = useState<string | null>(null);
  // The completed report — enables the in-place follow-up chat. Cleared on re-run.
  const [report, setReport] = useState<string | null>(null);

  const run = () => {
    const built = tool.input!.buildBody(input.trim());
    if ("error" in built && typeof (built as { error?: unknown }).error === "string") {
      setErr((built as { error: string }).error);
      return;
    }
    setErr(null);
    setReport(null);
    setBody(built as Record<string, unknown>);
    setTimeout(() => ref.current?.start(), 0);
  };

  const rerun = () => {
    setReport(null);
    ref.current?.start();
  };

  return (
    <div className="space-y-4">
      {tool.input ? (
        <div>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                run();
              }
            }}
            rows={tool.input.rows ?? 3}
            placeholder={tool.input.placeholder}
            className="w-full resize-y rounded-md border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-brand-700 focus:outline-none"
          />
          {err ? <div className="mt-1.5 text-[12px] text-oxblood-300">{err}</div> : null}
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-neutral-600">⌘/Ctrl + Enter</span>
            <button
              type="button"
              onClick={run}
              disabled={!input.trim()}
              className="inline-flex items-center gap-1.5 rounded-md border border-brand-600 bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {tool.input.submitLabel ?? "Run"}
              <CornerDownLeft className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={rerun}
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-950/60 px-3 py-1.5 text-xs font-medium text-neutral-300 transition hover:border-neutral-600 hover:text-white"
          >
            <RotateCw className="h-3.5 w-3.5" strokeWidth={2} />
            Run again
          </button>
        </div>
      )}

      <AgentRun
        ref={ref}
        endpoint={tool.endpoint}
        body={body}
        autoStart={Boolean(tool.instant)}
        webhookTitle={tool.webhookTitle}
        webhookSource={tool.webhookSource}
        emptyHint={tool.hint}
        onReport={setReport}
      />

      {/* In-place follow-up: once the report lands, converse about it right here.
          Seeded with the report (agent gets it as context); own ephemeral session
          so it doesn't touch the global chat thread. */}
      {report ? (
        <div className="border-t border-neutral-800/80 pt-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-neutral-400">
            <MessagesSquare className="h-3.5 w-3.5 text-brand-400" strokeWidth={2} />
            Ask a follow-up
          </div>
          <ControlChatPanel seedContext={report} ephemeral embedded />
        </div>
      ) : null}
    </div>
  );
}

// ── the tool registry ─────────────────────────────────────────────────────────

export const AGENT_TOOLS: Record<string, AgentToolConfig> = {
  guardian: {
    endpoint: "/api/guardian",
    webhookTitle: "AI agent activity",
    webhookSource: "guardian",
    hint: <p className="text-sm text-neutral-500">Reviewing AI agents, sessions, models, and Agentic Threat Scores in this tenant…</p>,
    instant: { body: {} },
  },
  "guardian-prompts": {
    endpoint: "/api/guardian/prompts",
    webhookTitle: "AI agent prompts",
    webhookSource: "guardian",
    hint: (
      <p className="text-sm text-neutral-500">
        Ask about what users have prompted AI agents in this tenant — the answer quotes the actual prompt text from Guardian.
      </p>
    ),
    input: {
      placeholder:
        "e.g. Show recent prompts on host WS-FIN-0042 · Any prompts trying to access secrets? · What was prompted in the flagged Claude Code sessions?",
      rows: 2,
      submitLabel: "Ask",
      buildBody: (v) => ({ input: v }),
    },
  },
};
