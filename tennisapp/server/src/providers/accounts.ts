import type { Providers } from "../providers.js";
import { PATIENCE_MS, type Fetch } from "./http.js";

/** Supabase's admin API. The key can do anything, so it lives only here and only on the server. New secret keys go in `apikey` alone; as a bearer token they are refused. */
export function supabaseAccounts(fetch: Fetch, s: { url: string; key: string }): NonNullable<Providers["accounts"]> {
  return {
    async remove(subject) {
      const res = await fetch(`${s.url.replace(/\/$/, "")}/auth/v1/admin/users/${encodeURIComponent(subject)}`, {
        method: "DELETE", redirect: "error", signal: AbortSignal.timeout(PATIENCE_MS), headers: { apikey: s.key },
      }).catch(() => null);
      return res !== null && (res.ok || res.status === 404);
    },
  };
}
