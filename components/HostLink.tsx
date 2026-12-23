import Link from "next/link";
import { Server } from "lucide-react";
import { hostHref } from "@/lib/hosts/host-ref";
import { smallButton } from "./ui";

/** A hostname that opens its page. Falls back to plain text when the name
 *  can't be looked up. */
export default function HostLink({
  host,
  aid,
  className = "",
  onClick,
}: {
  host?: string | null;
  aid?: string | null;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
}) {
  const href = hostHref(host, aid);
  const text = host || aid || "Unknown host";
  if (!href) return <span className={className}>{text}</span>;
  return (
    <Link href={href} onClick={onClick} className={`underline-offset-4 hover:underline ${className}`}>
      {text}
    </Link>
  );
}

/** The same link as a row action, for places that don't show the name. */
export function OpenHost({ host, aid, onClick }: { host?: string | null; aid?: string | null; onClick?: (e: React.MouseEvent) => void }) {
  const href = hostHref(host, aid);
  if (!href) return null;
  return (
    <Link href={href} onClick={onClick} className={smallButton}>
      <Server className="h-3.5 w-3.5" strokeWidth={1.75} />
      Open host
    </Link>
  );
}
