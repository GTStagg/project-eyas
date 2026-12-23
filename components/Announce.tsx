"use client";

/** Tells a screen reader about something that happened elsewhere on the page.
 *  Never pass streaming text: it would be read out over and over. */
export default function Announce({ text, urgent = false }: { text: string; urgent?: boolean }) {
  return (
    <p role={urgent ? "alert" : "status"} className="sr-only">
      {text}
    </p>
  );
}
