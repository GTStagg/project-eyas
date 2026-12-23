import { redirect } from "next/navigation";
import { isRegistered } from "@/lib/auth/store";
import SignInBrand from "@/components/SignInBrand";
import { LoginForm } from "./form";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ next?: string; err?: string }>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  if (!(await isRegistered())) {
    redirect("/register");
  }
  const params = await searchParams;
  const configError = params.err === "config";
  return (
    <div className="relative z-10 flex min-h-screen">
      <div aria-hidden="true" className="relative hidden flex-1 overflow-hidden bg-[#02040a] lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative, already sized */}
        <img src="/sign-in-falcon.webp" alt="" className="absolute inset-0 m-auto w-full max-w-4xl" />
      </div>
      <main className="mx-auto flex w-full max-w-md flex-col justify-center px-6 py-16 lg:mx-0 lg:max-w-lg lg:px-14">
      <SignInBrand />
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      </header>
      {configError ? (
        <p className="mb-4 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          Server is missing <span className="font-mono">AUTH_SESSION_SECRET</span>. Set it in the environment and restart.
        </p>
      ) : null}
      <LoginForm next={params.next ?? "/inbox"} />
      </main>
    </div>
  );
}
