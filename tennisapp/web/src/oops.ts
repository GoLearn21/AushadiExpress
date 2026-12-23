/** Tells Rally when the app itself breaks. Quietly, and only a few times: a broken screen can break in a loop. */
import { CLIENT_VERSION, Refused, Unreachable, type Api } from "./api.js";

const MOST = 5;
export function oops(api: Api): void {
  let sent = 0;
  const report = (e: unknown) => {
    // No signal, a no from the server and someone leaving a screen are not the app breaking.
    if (e instanceof Unreachable || e instanceof Refused || (e instanceof DOMException && e.name === "AbortError") || sent >= MOST) return;
    sent++;
    const where = e instanceof Error ? e.stack?.split("\n").find((l) => /:\d+:\d+/.test(l))?.trim() ?? "" : "";
    api.post("/v1/oops", { message: `${String(e)} ${where}`.slice(0, 300), build: CLIENT_VERSION, screen: `/${location.pathname.split("/")[1]}`, reqId: api.lastRequest() }).catch(() => {});
  };
  addEventListener("error", (e) => report(e.error ?? e.message));
  addEventListener("unhandledrejection", (e) => report(e.reason));
}
