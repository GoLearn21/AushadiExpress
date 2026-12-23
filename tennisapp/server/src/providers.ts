/**
 * Everything we call that isn't ours, as small interfaces. Tests pass fakes; production builds these
 * from the environment. A provider that isn't configured is null, and the feature says so.
 */
export type Heard = { text: string };
export type Listener = { name: string; hear(audio: Uint8Array, type: string, hints: string[], signal: AbortSignal): Promise<Heard> };
export type Sent = { ok: true; id: string | null } | { ok: false; gone: boolean; retry: boolean; error: string };
export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Providers = {
  /** Hosted open Whisper. The second is used when the first fails. */
  listeners: Listener[];
  push: { publicKey: string; send(to: PushTarget, payload: string, urgent: boolean): Promise<Sent> } | null;
  sms: { send(to: string, body: string): Promise<Sent> } | null;
  email: { send(to: string, subject: string, body: string): Promise<Sent> } | null;
  operator: { send(title: string, body: string, urgent: boolean): Promise<Sent> } | null;
  /** Percent, 0 to 100. Null when nobody knows. */
  weather: { chanceOfRain(lat: number, lon: number, at: Date): Promise<number | null> } | null;
  /** Tells an outside watcher the clock is running. Silence is the alarm. */
  heartbeat: (() => Promise<void>) | null;
  /** Deletes a sign-in for good. True once it is gone, however many times it is asked. */
  accounts: { remove(subject: string): Promise<boolean> } | null;
  /** Where links in texts and emails start. Null leaves the link out. */
  webUrl: string | null;
};
export const NO_PROVIDERS: Providers = { listeners: [], push: null, sms: null, email: null, operator: null, weather: null, heartbeat: null, accounts: null, webUrl: null };
