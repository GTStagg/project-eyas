import { redirect } from "next/navigation";

// Home and the inbox became one first screen. Old links still work.
export default function HomePage() {
  redirect("/inbox");
}
