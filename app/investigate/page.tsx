import { redirect } from "next/navigation";
import { hostHref } from "@/lib/hosts/host-ref";

// The report now lives on each host's own page. Old links land there, and
// nothing starts until someone asks for it.
export default async function InvestigatePage({ searchParams }: { searchParams: Promise<{ host?: string | string[] }> }) {
  const { host } = await searchParams;
  redirect(hostHref(Array.isArray(host) ? host[0] : host) ?? "/hosts");
}
