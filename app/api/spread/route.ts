import { NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api/respond";
import { readSpread } from "@/lib/hosts/spread";
import { parseSpread } from "@/lib/spread";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/spread?kind=file|account|command&value=<one or more>&technique=
// The hosts and accounts it was detected on in 30 days, in order.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const anchor = parseSpread(q.get("kind"), q.getAll("value"), q.get("technique") ?? undefined);
  if (!anchor) return fail("That can't be looked up in Falcon.");
  try {
    return NextResponse.json(await readSpread(anchor));
  } catch (err) {
    return serverError(err);
  }
}
