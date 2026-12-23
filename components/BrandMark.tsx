import { useId } from "react";
import { MARK, MARK_INK, MARK_RATIO, MARK_VIEWBOX } from "./brandShapes";

/** The Eyas falcon. Silver on dark, graphite on light (--mark-* in globals.css). */
export default function BrandMark({ width = 32, className = "" }: { width?: number; className?: string }) {
  // Unique ids: a gradient inside a hidden copy of the menu doesn't paint.
  const id = useId();
  const gradient = (name: keyof typeof MARK_INK, a: string, b: string) => {
    const { from, to } = MARK_INK[name];
    return (
      <linearGradient id={`${id}${name}`} x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: a }} />
        <stop offset="1" style={{ stopColor: b }} />
      </linearGradient>
    );
  };
  return (
    <svg width={width} height={width / MARK_RATIO} viewBox={MARK_VIEWBOX} fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
      <defs>
        {gradient("crown", "var(--mark-hi)", "var(--mark-mid)")}
        {gradient("mid", "var(--color-brand-600)", "var(--mark-mid)")}
        {gradient("face", "var(--mark-hi)", "var(--mark-lo)")}
        {gradient("red", "var(--color-brand-600)", "var(--color-brand-800)")}
      </defs>
      <path d={MARK.redFeather} fill={`url(#${id}red)`} />
      <path d={MARK.midFeather} fill={`url(#${id}mid)`} />
      <path d={MARK.face} fill={`url(#${id}face)`} />
      <path d={MARK.crown} fill={`url(#${id}crown)`} />
      <path d={MARK.eye} fill="var(--color-brand-600)" />
      <circle {...MARK.nostril} fill="var(--mark-lo)" />
    </svg>
  );
}
