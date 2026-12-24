import "server-only";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { rawDb } from "@/lib/db/client";
import { keepInput, outcomeOf } from "./outcome";

// Writes the lasting record of approval requests answered in a conversation.
// A record that can't be written never blocks or repeats the action itself.

type Call = { id: string; tool: string; sessionId?: string };

function add(call: Call, kind: "answer" | "result", detail: Record<string, unknown>): void {
  try {
    rawDb()
      .prepare("INSERT INTO chat_approvals (env_id, session_id, tool_use_id, at, kind, tool, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(getActiveEnvironmentId(), call.sessionId ?? null, call.id, Date.now(), kind, call.tool, JSON.stringify(detail));
  } catch (e) {
    console.error("[decisions] an approval couldn't be recorded:", e instanceof Error ? e.message : String(e));
  }
}

export const recordAnswer = (call: Call, answer: "allow" | "deny" | "timeout", input: Record<string, unknown>) =>
  add(call, "answer", { answer, input: keepInput(input) });

export const recordResult = (call: Call, content: string, isError: boolean) => add(call, "result", outcomeOf(content, isError));
