import type { Providers } from "../providers.js";

/** Everything by email, and by text as well when it can't wait. */
export function operatorChannel(email: Providers["email"], sms: Providers["sms"], to: { email: string; phone: string }): Providers["operator"] {
  const mail = email && to.email ? (title: string, body: string) => email.send(to.email, title, body) : null;
  const text = sms && to.phone ? (title: string, body: string) => sms.send(to.phone, `Rally: ${title}. ${body}`) : null;
  if (!mail && !text) return null;
  return {
    async send(title, body, urgent) {
      const sent = await Promise.all([mail?.(title, body), urgent || !mail ? text?.(title, body) : undefined].filter((x) => x !== undefined));
      // A page that hasn't reached the phone yet is tried again, even if the email went.
      return sent.find((s) => !s.ok && s.retry) ?? sent.find((s) => s.ok) ?? sent[0]!;
    },
  };
}
