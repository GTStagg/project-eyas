import BrandMark from "./BrandMark";
import Wordmark from "./Wordmark";

/** Logo at the top of the signed-out pages. The last line is the only
 *  disclaimer those pages have: signed-in pages get theirs from the footer. */
export default function SignInBrand() {
  return (
    <div className="mb-10 flex flex-col items-center gap-6 text-center">
      <div className="flex flex-col items-center gap-4 text-neutral-50">
        <BrandMark width={104} />
        <Wordmark height={30} />
        <p className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.28em] text-neutral-300">
          <span aria-hidden="true" className="h-px w-6 bg-brand-600" />
          Agentic Console
          <span aria-hidden="true" className="h-px w-6 bg-brand-600" />
        </p>
      </div>
      <p className="text-xs leading-relaxed text-neutral-500">
        Powered by eyas-mcp. Data from CrowdStrike Falcon.
        <br />
        Not an official CrowdStrike product.
      </p>
    </div>
  );
}
