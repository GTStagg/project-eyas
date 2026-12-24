import BrandMark from "./BrandMark";

/** Falcon and name side by side, for the menu. */
export default function BrandLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark width={38} />
      <span aria-hidden="true" className="h-7 w-px shrink-0 rotate-12 bg-brand-600" />
      <span className="text-[21px] font-[650] leading-none tracking-[-0.01em] text-neutral-50">Eyas</span>
    </span>
  );
}
