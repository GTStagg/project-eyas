"use client";

// "Have Claude write this up": what you'll get, the button, then the report in
// place with a follow-up box. Never starts by itself, because each run costs.

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import AgentRun, { type AgentRunHandle } from "./AgentRun";
import { ControlChatPanel } from "./panels/ControlChatPanel";
import { primaryButton, quietButton } from "./ui";

export default function AgentReport({
  title,
  description,
  action = "Write report",
  main = false,
  endpoint,
  body = {},
  webhookTitle,
  webhookSource,
}: {
  title: string;
  description: string;
  action?: string;
  /** The page exists for this report, so its button is the main one. */
  main?: boolean;
  endpoint: string;
  body?: Record<string, unknown>;
  webhookTitle: string;
  webhookSource: string;
}) {
  const ref = useRef<AgentRunHandle>(null);
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const [report, setReport] = useState<string | null>(null);

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-neutral-800 bg-neutral-900/30 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-base font-semibold text-neutral-50">{title}</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-neutral-400">{description}</p>
        </div>
        <button
          type="button"
          disabled={state === "running"}
          title="Read-only. Uses Claude credit."
          onClick={() => {
            setState("running");
            setReport(null);
            ref.current?.start();
          }}
          className={`${main && state === "idle" ? primaryButton : quietButton} shrink-0 self-start sm:self-center`}
        >
          {state === "running" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {state === "running" ? "Working" : state === "done" ? "Run again" : action}
        </button>
      </div>
      <AgentRun
        ref={ref}
        endpoint={endpoint}
        body={body}
        webhookTitle={webhookTitle}
        webhookSource={webhookSource}
        onReport={setReport}
        onFinish={() => setState("done")}
      />
      {report && (
        <div className="border-t border-neutral-800 pt-4">
          <h3 className="mb-2 text-sm font-medium text-neutral-200">Ask about this report</h3>
          <ControlChatPanel key={report} seedContext={report} ephemeral embedded />
        </div>
      )}
    </section>
  );
}
