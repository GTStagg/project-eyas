import BrandMark from "./BrandMark";

/** Falcon and name side by side, for the menu. */
export default function BrandLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark width={38} />
      <span aria-hidden="true" className="h-7 w-px shrink-0 rotate-12 bg-brand-600" />
      <span className="leading-none">
        <span className="block text-[19px] font-[650] tracking-[-0.01em] text-neutral-50">Eyas</span>
        <span className="mt-1 block whitespace-nowrap text-[9px] font-medium uppercase tracking-[0.12em] text-neutral-400">Agentic Console</span>
      </span>
    </span>
  );
}
