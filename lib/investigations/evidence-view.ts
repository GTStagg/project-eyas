// Turns a stored tool result back into fields people can read. Results are kept
// exactly as the agent saw them: a totals line, one or more JSON objects and a
// closing note, often cut at a length limit. Pure
// (scripts/test-investigations.mjs).

export type Readable = {
  values: unknown[];
  /** How many records matched in Falcon, when the result says. */
  total?: number;
  /** The result was cut, so the last record may be missing parts. */
  cut: boolean;
};

const TOTALS = /^\[Search totals: (\d+)[^\n]*\n/;
const NOTE = /\n\n\[(Truncated|Note): [^\n]*\]\s*$/;

/** Null when it isn't JSON, so the page shows the text as it is. */
export function readEvidence(output: string): Readable | null {
  const totals = TOTALS.exec(output);
  const note = NOTE.exec(output);
  const body = output.slice(totals?.[0].length ?? 0, note?.index);
  const values: unknown[] = [];
  let cut = note?.[1] === "Truncated";
  let at = 0;
  while (at < body.length) {
    if (/\s/.test(body[at])) {
      at++;
      continue;
    }
    if (body[at] !== "{" && body[at] !== "[") return null;
    const one = scan(body, at);
    try {
      values.push(JSON.parse(one.json));
    } catch {
      return null;
    }
    if (one.cut) cut = true;
    at = one.end;
  }
  return values.length ? { values, cut, ...(totals && { total: Number(totals[1]) }) } : null;
}

/** One JSON value from `start`. If the text ends inside it, everything up to
 *  the last complete part is kept and the brackets are closed. */
function scan(s: string, start: number): { json: string; end: number; cut: boolean } {
  const open: string[] = [];
  let text = false;
  let whole = "";
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (text) {
      if (c === "\\") i++;
      else if (c === '"') text = false;
    } else if (c === '"') text = true;
    else if (c === "{" || c === "[") {
      open.push(c === "{" ? "}" : "]");
    } else if (c === "}" || c === "]") {
      open.pop();
      if (open.length === 0) return { json: s.slice(start, i + 1), end: i + 1, cut: false };
      whole = s.slice(start, i + 1) + [...open].reverse().join("");
    } else if (c === ",") whole = s.slice(start, i) + [...open].reverse().join("");
  }
  return { json: whole, end: s.length, cut: true };
}

/** Where the quote is in the text, allowing for JSON escaping and spacing. */
export function locate(output: string, quote: string): [number, number] | null {
  const parts = quote.trim().split(/([\\"\s]+)/).filter(Boolean);
  if (parts.length === 0) return null;
  const pattern = parts
    .map((p) => (/^[\\"\s]+$/.test(p) ? '(?:[\\\\"\\s]|\\\\[nrt])+' : p.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")))
    .join("");
  try {
    const m = new RegExp(pattern, "i").exec(output);
    return m ? [m.index, m.index + m[0].length] : null;
  } catch {
    return null;
  }
}

/** Is the quote inside one of these values? A quote that spans several fields
 *  can only be shown in the original text. */
export function holds(value: unknown, quote: string): boolean {
  if (value && typeof value === "object") return Object.values(value).some((v) => holds(v, quote));
  return (typeof value === "string" || typeof value === "number") && locate(String(value), quote) !== null;
}

const WORDS: Record<string, string> = {
  id: "ID", ip: "IP", ip4: "IP", pid: "process ID", ppid: "parent process ID", sid: "SID", os: "OS", ou: "OU", sha256: "SHA-256", md5: "MD5", url: "URL", fql: "FQL",
  cmdline: "command line", aid: "sensor ID", rtr: "RTR", ts: "time", cve: "CVE", dns: "DNS", mac: "MAC", filepath: "file path", filename: "file name",
};

/** "product_type_desc" and "RemotePort" as words. */
export function fieldName(key: string): string {
  const words = key
    .replace(/^[#@_]+/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .split(/[_\s.]+/)
    .filter(Boolean)
    .map((w) => WORDS[w.toLowerCase()] ?? w.toLowerCase());
  const s = words.join(" ");
  return s ? s[0].toUpperCase() + s.slice(1) : key;
}

export const isEmpty = (v: unknown): boolean =>
  v === null || v === undefined || v === "" || (typeof v === "object" && Object.values(v as object).every(isEmpty));
