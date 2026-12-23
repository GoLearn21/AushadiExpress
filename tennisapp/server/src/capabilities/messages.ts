import { z } from "zod";
import { capability } from "../capability.js";
import { isPushKey, isPushService } from "../providers/push.js";
import * as messages from "../services/messages.js";

const version = z.number().int().min(1);

export default [
  capability({ name: "my_messages", method: "GET", path: "/v1/messages", who: "player", screen: "/messages", input: z.object({}), run: messages.recentMessages }),
  capability({ name: "push_key", method: "GET", path: "/v1/push/key", who: "player", screen: "/me", input: z.object({}), run: async (ctx) => ({ key: ctx.deps.providers.push?.publicKey ?? null }) }),
  capability({
    name: "subscribe_push", method: "POST", path: "/v1/push/subscribe", who: "player", screen: "/me",
    input: z.object({
      endpoint: z.url().max(1024).refine(isPushService, "not a push service"),
      keys: z.object({ p256dh: z.base64url().length(87).refine(isPushKey, "not a key"), auth: z.base64url().length(22) }),
    }),
    run: messages.subscribe,
  }),
  capability({
    name: "set_phone", method: "POST", path: "/v1/me/phone", who: "player", screen: "/me",
    input: z.object({ phone: z.string().max(12).regex(/^\+1[2-9]\d{2}[2-9]\d{6}$/, "a US number, like +12125550123").nullable(), smsOk: z.boolean(), version })
      .refine((x) => x.phone !== null || !x.smsOk, "no number to text"),
    run: messages.setPhone,
  }),
  capability({ name: "my_consents", method: "GET", path: "/v1/consent", who: "player", screen: "/me", input: z.object({}), run: messages.consents }),
  capability({ name: "consent", method: "POST", path: "/v1/consent", who: "player", screen: "/me", refuses: ["unavailable"], input: z.object({ kind: z.enum(messages.CONSENT_KINDS), version, agreed: z.boolean() }), run: messages.consent }),
];
