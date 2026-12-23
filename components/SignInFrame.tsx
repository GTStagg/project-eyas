import type { ReactNode } from "react";
import BrandMark from "./BrandMark";

/** Frame for the signed-out pages: brand and form, with the artwork beside
 *  them on large screens. The disclaimer is the only one those pages have:
 *  signed-in pages get theirs from the footer. */
export default function SignInFrame({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <div className="relative z-10 flex min-h-screen">
      <main className={`mx-auto flex w-full flex-col justify-center px-6 py-14 lg:mx-0 lg:shrink-0 lg:px-16 ${wide ? "max-w-2xl" : "max-w-md lg:max-w-xl"}`}>
        <div className="mb-10">
          <div className="flex items-center gap-5">
            <BrandMark width={76} />
            <span aria-hidden="true" className="h-14 w-0.5 shrink-0 rotate-12 bg-brand-600" />
            <div>
              <p className="text-[44px] font-[650] leading-none tracking-[-0.02em] text-neutral-50">Eyas</p>
              <p className="mt-2.5 whitespace-nowrap text-xs font-medium uppercase tracking-[0.16em] text-neutral-400">Agentic Console</p>
            </div>
          </div>
          <p className="mt-7 text-sm leading-relaxed text-neutral-400">
            <span className="text-neutral-200">Powered by eyas-mcp</span>
            <br />
            Independent proof of concept. Not an official CrowdStrike product.
          </p>
        </div>
        {children}
      </main>
      <div aria-hidden="true" className="sign-in-art hidden flex-1 lg:block" />
    </div>
  );
}
