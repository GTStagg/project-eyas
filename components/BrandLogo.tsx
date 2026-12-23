import BrandMark from "./BrandMark";
import Wordmark from "./Wordmark";

/** Falcon and lettering side by side, for the menu. */
export default function BrandLogo() {
  return (
    <span className="flex items-center gap-2.5 text-neutral-50">
      <BrandMark width={34} />
      <span aria-hidden="true" className="h-5 w-px rotate-12 bg-brand-600" />
      <Wordmark height={14} />
    </span>
  );
}
