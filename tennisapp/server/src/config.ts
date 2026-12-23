/** Builds the app from the environment. The only place environment variables are read. */
import type { Deps } from "./app.js";
import { supabaseVerifier } from "./auth.js";
import { connect } from "./db.js";
import type { Providers } from "./providers.js";
import { supabaseAccounts } from "./providers/accounts.js";
import { resend } from "./providers/email.js";
import { PATIENCE_MS } from "./providers/http.js";
import { transcriber } from "./providers/listen.js";
import { operatorChannel } from "./providers/operator.js";
import { webPush } from "./providers/push.js";
import { twilio } from "./providers/sms.js";
import { nationalWeather } from "./providers/weather.js";

type Env = Record<string, string | undefined>;
export function providersFrom(env: Env, fetch: typeof globalThis.fetch = globalThis.fetch): Providers {
  const e = (k: string) => env[k]?.trim() ?? "";
  const email = e("RESEND_API_KEY") && e("EMAIL_FROM") ? resend(fetch, { key: e("RESEND_API_KEY"), from: e("EMAIL_FROM") }) : null;
  const sms = e("TWILIO_ACCOUNT_SID") && e("TWILIO_API_KEY") && e("TWILIO_API_SECRET") && e("TWILIO_SENDER")
    ? twilio(fetch, { account: e("TWILIO_ACCOUNT_SID"), key: e("TWILIO_API_KEY"), secret: e("TWILIO_API_SECRET"), sender: e("TWILIO_SENDER") }) : null;
  return {
    listeners: [
      ...(e("GROQ_API_KEY") ? [transcriber(fetch, { name: "Groq", url: "https://api.groq.com/openai/v1", key: e("GROQ_API_KEY"), model: "whisper-large-v3-turbo" })] : []),
      ...(e("LISTEN2_URL") && e("LISTEN2_KEY") && e("LISTEN2_MODEL") ? [transcriber(fetch, { name: new URL(e("LISTEN2_URL")).hostname, url: e("LISTEN2_URL"), key: e("LISTEN2_KEY"), model: e("LISTEN2_MODEL") })] : []),
    ],
    push: e("VAPID_PUBLIC_KEY") && e("VAPID_PRIVATE_KEY") && e("VAPID_SUBJECT")
      ? webPush(fetch, { publicKey: e("VAPID_PUBLIC_KEY"), privateKey: e("VAPID_PRIVATE_KEY"), subject: e("VAPID_SUBJECT") }) : null,
    sms, email,
    operator: operatorChannel(email, sms, { email: e("OPERATOR_EMAIL"), phone: e("OPERATOR_PHONE") }),
    weather: nationalWeather(fetch),
    heartbeat: e("HEARTBEAT_URL") ? async () => { await fetch(e("HEARTBEAT_URL"), { signal: AbortSignal.timeout(PATIENCE_MS) }).catch(() => {}); } : null,
    accounts: e("SUPABASE_URL") && e("SUPABASE_SECRET_KEY") ? supabaseAccounts(fetch, { url: e("SUPABASE_URL"), key: e("SUPABASE_SECRET_KEY") }) : null,
    webUrl: e("WEB_URL").replace(/\/$/, "") || null,
  };
}

export function depsFrom(env: Env): Deps {
  if (!env.SUPABASE_URL) throw new Error("SUPABASE_URL is not set");
  return {
    ...connect(env), verify: supabaseVerifier(env.SUPABASE_URL), now: () => new Date(),
    clockSecret: env.CRON_SECRET && env.CRON_SECRET.length >= 16 ? env.CRON_SECRET : null,
    providers: providersFrom(env), build: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    log: (line) => { (line.level === "error" ? console.error : console.log)(JSON.stringify(line)); },
  };
}
