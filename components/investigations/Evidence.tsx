"use client";

// One stored result: as labelled fields by default, or exactly as Falcon
// returned it. The quote that brought the reader here is highlighted in both.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fieldName, holds, isEmpty, locate, readEvidence } from "@/lib/investigations/evidence-view";
import type { EvidenceItem } from "@/lib/investigations/types";
import type { LookKind } from "@/lib/look";
import { Look } from "../Look";
import { ago, quietButton } from "./shared";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const LOOKS: Record<string, LookKind> = { sha256: "file", user_name: "account", user: "account", username: "account", last_login_user: "account", device_id: "host", aid: "host", hostname: "host" };
/** What a record is called, best first. */
const TITLES = ["display_name", "name", "hostname", "filename", "image", "cmdline", "user_name", "kind", "type", "title"];
const HIDDEN = new Set(["ok", "cid"]);
const FIRST = 8;

export default function EvidenceBody({ item, quote }: { item: EvidenceItem; quote?: string }) {
  const body = useRef<HTMLDivElement>(null);
  const read = useMemo(() => (item.isError ? null : readEvidence(item.output)), [item]);
  const inFields = Boolean(read && (!quote || read.values.some((v) => holds(v, quote))));
  const [original, setOriginal] = useState(!inFields);
  useEffect(() => {
    body.current?.querySelector("mark")?.scrollIntoView({ block: "center" });
  }, [item.ref, quote, original]);
  const hit = quote ? locate(item.output, quote) : null;
  const input = JSON.stringify(item.input, null, 2);
  const records = read && (read.values.length > 1 ? read.values : Array.isArray(read.values[0]) ? (read.values[0] as unknown[]) : null);
  return (
    <div ref={body} className="space-y-5 text-sm">
      {read && (
        <div role="group" aria-label="How to show this" className="flex w-fit rounded-lg border border-neutral-800 p-0.5">
          {([["Fields", false], ["Original", true]] as const).map(([label, value]) => (
            <button
              key={label}
              type="button"
              aria-pressed={original === value}
              onClick={() => setOriginal(value)}
              className={`rounded-md px-3 py-1 text-[13px] transition-colors ${original === value ? "bg-neutral-800 text-neutral-50" : "text-neutral-400 hover:text-neutral-100"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {quote && original && read && !inFields && <p className="text-xs text-neutral-500">The quote spans several fields, so this shows the original.</p>}
      {input !== "{}" && (
        <details>
          <summary className="cursor-pointer text-neutral-400 hover:text-neutral-200">What was asked</summary>
          <pre className="mt-2 whitespace-pre-wrap break-all rounded-lg bg-neutral-900/60 p-3 font-mono text-[12px] text-neutral-400">{input}</pre>
        </details>
      )}
      {read && !original ? (
        <>
          {(read.total !== undefined || read.cut) && (
            <p className="text-xs text-neutral-500">
              {[
                read.total !== undefined && records && `${records.length.toLocaleString()} of ${read.total.toLocaleString()} matching records.`,
                read.cut && "The result was long, so only the first part was kept. The agent saw the same part.",
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
          )}
          {records ? <Records list={records} quote={quote} /> : <Fields value={read.values[0]} quote={quote} depth={0} />}
          <p className="text-xs text-neutral-500">Empty fields are left out.</p>
        </>
      ) : (
        <pre className="whitespace-pre-wrap break-all font-mono text-[12.5px] leading-relaxed text-neutral-300">
          {hit ? <Marked text={item.output} at={hit} /> : item.output || "Nothing was returned."}
        </pre>
      )}
    </div>
  );
}

function Marked({ text, at }: { text: string; at: [number, number] }) {
  return (
    <>
      {text.slice(0, at[0])}
      <mark className="rounded bg-teal-900 px-0.5 text-teal-100">{text.slice(at[0], at[1])}</mark>
      {text.slice(at[1])}
    </>
  );
}

function Records({ list, quote }: { list: unknown[]; quote?: string }) {
  const [all, setAll] = useState(false);
  // One holding the quote is always shown.
  const shown = list.map((v, i) => ({ v, i })).filter(({ v, i }) => all || i < FIRST || (quote && holds(v, quote)));
  if (list.every((v) => !v || typeof v !== "object")) return <Plain value={list.map(String).join(", ")} quote={quote} />;
  return (
    <div className="space-y-2.5">
      {shown.map(({ v, i }) => (
        <div key={i} className="rounded-lg border border-neutral-800 px-3.5 py-3">
          <Fields value={v} quote={quote} depth={1} titled />
        </div>
      ))}
      {list.length > shown.length && (
        <button type="button" className={quietButton} onClick={() => setAll(true)}>Show {list.length - shown.length} more</button>
      )}
    </div>
  );
}

function Fields({ value, quote, depth, titled = false }: { value: unknown; quote?: string; depth: number; titled?: boolean }) {
  if (Array.isArray(value)) return <Records list={value} quote={quote} />;
  if (!isObj(value)) return <Plain value={value} quote={quote} />;
  const title = titled ? TITLES.find((k) => typeof value[k] === "string" && value[k] !== "" && String(value[k]).length < 90) : undefined;
  const rows = Object.entries(value).filter(([k, v]) => k !== title && !HIDDEN.has(k) && !isEmpty(v));
  const simple = rows.filter(([, v]) => typeof v !== "object");
  const nested = rows.filter(([, v]) => typeof v === "object");
  return (
    <div className="space-y-3">
      {title && (
        <p className="break-words font-medium text-neutral-50">
          <Leaf name={title} value={value[title]} quote={quote} />
        </p>
      )}
      {simple.length > 0 && (
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)]">
          {simple.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[13px] text-neutral-500">{fieldName(k)}</dt>
              <dd className="min-w-0 pb-1 text-neutral-200 [overflow-wrap:anywhere] sm:pb-0">
                <Leaf name={k} value={v} quote={quote} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {nested.map(([k, v]) => (
        <Group key={k} name={fieldName(k)} value={v} open={depth === 0 || Boolean(quote && holds(v, quote))}>
          <Fields value={v} quote={quote} depth={depth + 1} />
        </Group>
      ))}
    </div>
  );
}

function Group({ name, value, open, children }: { name: string; value: unknown; open: boolean; children: ReactNode }) {
  const list = Array.isArray(value) ? value : null;
  if (list && list.every((v) => !v || typeof v !== "object")) {
    return (
      <div>
        <p className="text-[13px] text-neutral-500">{name}</p>
        <div className="mt-0.5 text-neutral-200 [overflow-wrap:anywhere]">{children}</div>
      </div>
    );
  }
  return (
    <details open={open}>
      <summary className="cursor-pointer text-[13px] font-medium text-neutral-300 hover:text-neutral-50">
        {name}
        {list && <span className="font-normal text-neutral-500"> {list.length}</span>}
      </summary>
      <div className="mt-2 border-l border-neutral-800 pl-3.5">{children}</div>
    </details>
  );
}

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;

function Leaf({ name, value, quote }: { name: string; value: unknown; quote?: string }) {
  const kind = LOOKS[name.toLowerCase()];
  if (kind && typeof value === "string" && !(quote && locate(value, quote))) return <Look kind={kind} value={value} />;
  if (typeof value === "boolean") return <>{value ? "Yes" : "No"}</>;
  return (
    <>
      <Plain value={value} quote={quote} />
      {typeof value === "string" && TIME.test(value) && <span className="text-neutral-500"> ({ago(value)})</span>}
    </>
  );
}

function Plain({ value, quote }: { value: unknown; quote?: string }) {
  const text = String(value);
  const hit = quote ? locate(text, quote) : null;
  const body = hit ? <Marked text={text} at={hit} /> : text;
  return text.length > 400 ? <span className="block max-h-48 overflow-auto rounded-md bg-neutral-900/60 p-2 font-mono text-[12px]">{body}</span> : <>{body}</>;
}
