/** Builds the app from the environment. The only place environment variables are read. */
import type { Deps } from "./app.js";
import { supabaseVerifier } from "./auth.js";
import { connect } from "./db.js";
import { NO_PROVIDERS, type Providers } from "./providers.js";

type Env = Record<string, string | undefined>;
export function providersFrom(_env: Env): Providers { return NO_PROVIDERS; }

export function depsFrom(env: Env): Deps {
  if (!env.SUPABASE_URL) throw new Error("SUPABASE_URL is not set");
  return {
    ...connect(env), verify: supabaseVerifier(env.SUPABASE_URL), now: () => new Date(),
    clockSecret: env.CRON_SECRET && env.CRON_SECRET.length >= 16 ? env.CRON_SECRET : null,
    providers: providersFrom(env), build: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    log: (line) => { (line.level === "error" ? console.error : console.log)(JSON.stringify(line)); },
  };
}
