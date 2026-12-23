import { ECDH } from "node:crypto";
import webpush from "web-push";
import type { Providers, PushTarget } from "../providers.js";
import { deliver, type Fetch } from "./http.js";

/** The browsers' own push services. We post to an address a phone gave us, so it must be one of these. */
const SERVICES = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
export function isPushService(endpoint: string): boolean {
  const u = URL.canParse(endpoint) ? new URL(endpoint) : null;
  return u !== null && u.protocol === "https:" && !u.port && !u.username && !u.password && SERVICES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
}
/** A real point on the curve; anything else could never be encrypted to. */
export function isPushKey(p256dh: string): boolean {
  try { ECDH.convertKey(p256dh, "prime256v1", "base64url"); return true; } catch { return false; }
}

export function webPush(fetch: Fetch, vapid: { publicKey: string; privateKey: string; subject: string }): NonNullable<Providers["push"]> {
  return {
    publicKey: vapid.publicKey,
    send(to: PushTarget, payload: string, urgent: boolean) {
      const { endpoint, headers, body } = webpush.generateRequestDetails(to, payload, { vapidDetails: vapid, TTL: urgent ? 6 * 3600 : 24 * 3600, urgency: urgent ? "high" : "normal" });
      const { "Content-Length": _, ...rest } = headers as Record<string, string>;
      return deliver(fetch, "push", endpoint, { headers: { ...rest, TTL: String(rest.TTL) }, body: new Uint8Array(body as Buffer) }, {
        idOf: (res) => res.headers.get("location"), gone: (status) => status === 404 || status === 410,
      });
    },
  };
}
