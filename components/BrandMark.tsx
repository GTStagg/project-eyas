/** The Eyas falcon: the artist's file, unchanged. It is 100 px wide, so don't
 *  show it larger than that. On light pages it sits on a dark tile
 *  (.brand-mark in globals.css), because its edges are cut for dark surfaces. */
export default function BrandMark({ width = 32, className = "" }: { width?: number; className?: string }) {
  return (
    <span className={`brand-mark inline-flex shrink-0 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small and already sized */}
      <img src="/eyas-mark.png" alt="" width={width} height={Math.round(width * 0.68)} />
    </span>
  );
}
