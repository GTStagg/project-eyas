import { NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api/respond";
import { lookUp } from "@/lib/hosts/look";
import { parseLook } from "@/lib/look";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/look?kind=file|account&value=<SHA-256 or account name>
// Where else it shows up in Falcon. Read-only, no model. A host's quick look
// uses /api/hosts/detail.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const kind = q.get("kind");
  if (kind !== "file" && kind !== "account") return fail("Unknown kind.");
  const value = parseLook(kind, q.get("value"));
  if (!value) return fail(kind === "file" ? "That isn't a SHA-256 file hash." : "That isn't an account name Eyas can look up.");
  try {
    return NextResponse.json(await lookUp(kind, value));
  } catch (err) {
    return serverError(err);
  }
}
