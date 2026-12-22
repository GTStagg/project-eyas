import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// Page header: the page's name, one sentence on what it's for, and at most one
// main action. `eyebrow` is the name and `title` the sentence, which is how the
// call sites already read.
export default function PageHero({
  eyebrow,
  title,
  right,
}: {
  /** @deprecated not rendered; the menu carries the icon. */
  icon?: LucideIcon;
  eyebrow: string;
  title?: ReactNode;
  /** @deprecated not rendered. */
  subtitle?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold tracking-tight text-white">{eyebrow}</h1>
        {title && <p className="mt-1.5 max-w-2xl text-[15px] text-neutral-400">{title}</p>}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}
