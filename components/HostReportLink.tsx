import Link from "next/link";
import { FileText } from "lucide-react";
import { smallButton } from "./ui";

/** Row action on every table that names a host. "Investigate" is kept for the
 *  evidence-checked runs on Today. */
export default function HostReportLink({ host, onClick }: { host: string; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <Link
      href={`/investigate?host=${encodeURIComponent(host)}`}
      onClick={onClick}
      title="Claude writes a read-only report on this host"
      className={smallButton}
    >
      <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
      Host report
    </Link>
  );
}
