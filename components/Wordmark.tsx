import { WORD, WORD_RATIO, WORD_VIEWBOX } from "./brandShapes";

/** The EYAS lettering, in the current text colour with the red accent. */
export default function Wordmark({ height = 14, className = "" }: { height?: number; className?: string }) {
  return (
    <svg width={height * WORD_RATIO} height={height} viewBox={WORD_VIEWBOX} role="img" aria-label="Eyas" className={`shrink-0 ${className}`}>
      {WORD.letters.map((d) => (
        <path key={d} d={d} fill="currentColor" />
      ))}
      <path d={WORD.accent} fill="var(--color-brand-600)" />
    </svg>
  );
}
