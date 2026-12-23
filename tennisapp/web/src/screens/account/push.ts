/** Messages to this phone. The browser owns the permission; the server owns the list of phones. */
import type { App } from "../../app.js";

/** `add_to_home`: Apple only allows it for an app on the home screen. `not_yet`: our side isn't set up to send them. */
export type PushState = "on" | "off" | "refused" | "unsupported" | "add_to_home" | "not_yet";

const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const worker = () => navigator.serviceWorker.getRegistration();

export async function thisPhone(app: App): Promise<{ state: PushState; key: string | null }> {
  if (iPhone() && !installed()) return { state: "add_to_home", key: null };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return { state: "unsupported", key: null };
  if (Notification.permission === "denied") return { state: "refused", key: null };
  const { key } = await app.api.get<{ key: string | null }>("/v1/push/key");
  if (!key) return { state: "not_yet", key };
  const was = await (await worker())?.pushManager.getSubscription();
  // Someone else may have been signed in here when it was turned on. Saying it again changes nothing if not.
  if (was) await tellServer(app, was);
  return { state: was ? "on" : "off", key };
}

/** Straight from a tap: the browser only asks its own question then. */
export async function turnOn(app: App, key: string): Promise<PushState> {
  const said = await Notification.requestPermission();
  if (said !== "granted") return said === "denied" ? "refused" : "off";
  const there = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((ok) => setTimeout(ok, 8000, null))]);
  if (!there) throw new Error("Your browser isn't ready yet. Close Rally, open it again and try once more.");
  const sub = await there.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) })
    .catch(() => { throw new Error("Your browser couldn't turn them on. Try again in a minute."); });
  try { await tellServer(app, sub); } catch (e) { await sub.unsubscribe(); throw e; }
  return "on";
}
/** The server finds out the next time it sends one, and uses a text or an email instead. */
export async function turnOff(): Promise<void> {
  if ("serviceWorker" in navigator) await (await (await worker())?.pushManager?.getSubscription())?.unsubscribe();
}
const tellServer = (app: App, sub: PushSubscription) => { const { endpoint, keys } = sub.toJSON(); return app.api.post("/v1/push/subscribe", { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } }); };
