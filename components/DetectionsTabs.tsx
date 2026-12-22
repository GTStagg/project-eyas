import Link from "next/link";

const TABS = [
  { href: "/queue", label: "By priority" },
  { href: "/detections", label: "Newest" },
] as const;

/** Two views of the same detections. */
export default function DetectionsTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Detections view" className="inline-flex rounded-lg border border-neutral-800 p-0.5">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === current ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
            t.href === current ? "bg-neutral-800 text-neutral-50" : "text-neutral-400 hover:text-neutral-100"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
