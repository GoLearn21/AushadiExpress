import type { Providers } from "../providers.js";
import { deliver, type Fetch } from "./http.js";

/** Replied STOP; not a real number; a landline. */
const UNREACHABLE = [21610, 21211, 21614];

/** `sender` is a phone number or a Messaging Service id ("MG..."). */
export function twilio(fetch: Fetch, t: { account: string; key: string; secret: string; sender: string }): NonNullable<Providers["sms"]> {
  const from = t.sender.startsWith("MG") ? "MessagingServiceSid" : "From";
  return {
    send: (to, body) => deliver(fetch, "sms", `https://api.twilio.com/2010-04-01/Accounts/${t.account}/Messages.json`, {
      headers: { authorization: `Basic ${btoa(`${t.key}:${t.secret}`)}` }, body: new URLSearchParams({ To: to, [from]: t.sender, Body: body }),
    }, { idOf: (_, sent) => sent.sid, gone: (_, code) => UNREACHABLE.includes(code as number) }),
  };
}
