import type { Providers } from "../providers.js";
import { deliver, type Fetch } from "./http.js";

/** They allow 10 requests a second. Everything that waited for morning goes at 8, and a refused email has few tries left. */
const GAP_MS = 125;

export function resend(fetch: Fetch, r: { key: string; from: string }): NonNullable<Providers["email"]> {
  let free = 0;
  return {
    async send(to, subject, text) {
      const now = Date.now(), at = Math.max(now, free);
      free = at + GAP_MS;
      if (at > now) await new Promise((go) => setTimeout(go, at - now));
      return deliver(fetch, "email", "https://api.resend.com/emails", {
        headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json" }, body: JSON.stringify({ from: r.from, to: [to], subject, text }),
      }, { idOf: (_, sent) => sent.id });
    },
  };
}
