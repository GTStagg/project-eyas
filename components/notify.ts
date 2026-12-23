// Desktop notifications, off until the operator turns them on. They only say
// that something is waiting: no hostnames or detection names, because they
// can show on a locked screen.

const KEY = "eyas-notify";

/** Browsers only offer these on https or localhost. */
export const canNotify = () => typeof window !== "undefined" && window.isSecureContext && "Notification" in window;

export function notifyOn(): boolean {
  try {
    return canNotify() && Notification.permission === "granted" && localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

/** Call from a click: browsers only show their prompt then. */
export async function setNotify(on: boolean): Promise<"on" | "off" | "blocked"> {
  if (on && (await Notification.requestPermission()) !== "granted") return "blocked";
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    return "off";
  }
  return on ? "on" : "off";
}

/** Only while the window isn't in front. The tag stops several tabs from
 *  showing the same thing more than once. */
export function notify(tag: string, body: string, onOpen?: () => void): void {
  if (!notifyOn() || document.hasFocus()) return;
  const n = new Notification("Eyas", { body, tag });
  n.onclick = () => {
    window.focus();
    onOpen?.();
    n.close();
  };
}
