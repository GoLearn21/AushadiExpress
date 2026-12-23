/** What every screen is handed. */
import type { Api } from "./api.js";
import { Unreachable } from "./api.js";
import { keep, kept } from "./cache.js";
import type { Outbox } from "./outbox.js";
import type { Go, Route as AnyRoute, Screen as AnyScreen } from "./router.js";
import type { Session } from "./session.js";

/** What GET /v1/me answers. */
export type Me = {
  firstName: string; phone: string | null; smsOk: boolean; band: string;
  level: { sure: true; level: number; from: number; to: number } | { sure: false; from: number; to: number };
  market: { id: string; name: string }; home: { id: string; name: string };
  maxTravelMinutes: number; hasPhoto: boolean; photo: string | null; matchesCounted: number; paused: boolean; availabilityStale: boolean;
};
export type App = {
  api: Api; session: Session; go: Go; providers: Array<"apple" | "google">;
  /** Null when signed out, "new" when signed in but not joined. */
  me(fresh?: boolean): Promise<Me | "new" | null>;
  /** Asks first if a score is still waiting to be sent. Rejects with an AbortError, which `button` ignores, if they'd rather stay. */
  signOut(): Promise<void>;
  /** Scores that haven't been sent yet. */
  outbox: Outbox;
};
export type Route = AnyRoute<App>;
export type Screen = AnyScreen<App>;

/** Paints now if we can, from the last good copy when there is no signal, and says how old that is. */
export async function load<T>(app: App, path: string, signal: AbortSignal, paint: (value: T, stale: string | null) => void): Promise<void> {
  try {
    const value = await app.api.get<T>(path, signal);
    signal.throwIfAborted();
    keep(path, value); paint(value, null);
  } catch (e) {
    const was = e instanceof Unreachable ? kept<T>(path) : null;
    if (!was || signal.aborted) throw e;
    paint(was.value, `No signal. This is from ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", ...(Date.now() - was.at > 72_000_000 && { weekday: "short" }) }).format(was.at)}.`);
  }
}
