/** Who is signed in. Supabase keeps the sign-in; everything Rally knows about a person comes from our own server. */
import { AuthClient, isAuthRetryableFetchError } from "@supabase/auth-js";
import { Unreachable } from "./api.js";

export type Provider = "apple" | "google";
export type Session = {
  signedIn(): Promise<boolean>;
  token(fresh: boolean): Promise<string | null>;
  /** Which sign-in this phone holds. Known at once, even with no signal. */
  who(): string | null;
  /** Leaves for the provider's page and comes back to `/`. */
  with(provider: Provider): Promise<void>;
  /** Emails a six-digit code. A code, not a link: a link would open outside the installed app. */
  sendCode(email: string): Promise<void>;
  checkCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;
};

const say = (e: { status?: number | undefined; code?: string | undefined }): Error => new Error(
  e.status === 429 ? "That's a lot of tries. Wait a minute, then try again."
  : e.code === "otp_expired" || e.code === "invalid_credentials" ? "That code didn't work. Check it, or ask for a new one."
  : e.code === "email_address_invalid" || e.code === "validation_failed" ? "Check that email address."
  : e.status === undefined || e.status === 0 || e.status >= 500 ? "I can't reach the sign-in service right now. Try again."
  : "That didn't work. Try again.");

const KEPT = "rally-session";
export function supabaseSession(url: string, key: string): Session {
  const auth = new AuthClient({ url: `${url}/auth/v1`, headers: { apikey: key }, storageKey: KEPT, flowType: "pkce", detectSessionInUrl: true, autoRefreshToken: true, persistSession: true });
  return {
    // No signal is not the same as signed out.
    async signedIn() { const { data, error } = await auth.getSession(); return data.session !== null || isAuthRetryableFetchError(error); },
    async token(fresh) {
      const { data, error } = fresh ? await auth.refreshSession() : await auth.getSession();
      if (isAuthRetryableFetchError(error)) throw new Unreachable();
      return data.session?.access_token ?? null;
    },
    who() { try { return (JSON.parse(localStorage.getItem(KEPT) ?? "null") as { user?: { id: string } } | null)?.user?.id ?? null; } catch { return null; } },
    async with(provider) { const { error } = await auth.signInWithOAuth({ provider, options: { redirectTo: `${location.origin}/` } }); if (error) throw say(error); },
    async sendCode(email) { const { error } = await auth.signInWithOtp({ email }); if (error) throw say(error); },
    async checkCode(email, code) { const { error } = await auth.verifyOtp({ email, token: code, type: "email" }); if (error) throw say(error); },
    // Even with no signal, this phone forgets.
    async signOut() { await auth.signOut({ scope: "local" }); },
  };
}
