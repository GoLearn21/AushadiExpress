/**
 * The only way to the server. A change carries a key made once, so sending it again after a lost
 * answer is safe; that is why this file, and nothing above it, retries.
 */
export const CLIENT_VERSION = "0.2.0";

/** The server said no, and `message` is what to tell the Player. */
export class Refused extends Error {
  constructor(readonly code: string, say: string, readonly status: number, readonly reqId: string | null, readonly detail?: unknown) { super(say); }
}
/** No answer. A change may or may not have happened: sending it again with the same key settles it. */
export class Unreachable extends Error { constructor() { super("I can't reach Rally right now. Check your signal and try again."); } }

export type Api = {
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  post<T>(path: string, body?: object, how?: { key?: string; signal?: AbortSignal }): Promise<T>;
  upload<T>(path: string, bytes: Uint8Array | Blob, type: string, signal?: AbortSignal): Promise<T>;
  /** A picture only this Player may fetch, as an address an <img> can use. Null if there isn't one. */
  photo(path: string): Promise<string | null>;
  /** The number of the last thing asked, so a person can look up what went wrong. */
  lastRequest(): string | null;
};

export const newKey = () => crypto.randomUUID();
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); no(signal.reason); }, { once: true });
});
const older = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return (x![i] ?? 0) < (y![i] ?? 0);
  return false;
};

export function api(o: {
  /** `fresh` asks for a new one, after the server has turned the last one down. */
  token(fresh: boolean): Promise<string | null>;
  onSignedOut(): void;
  onTooOld(): void;
  fetch?: typeof fetch;
  /** Between tries, in ms. */
  pauses?: number[];
  patience?: number;
}): Api {
  const go = o.fetch ?? fetch.bind(globalThis), pauses = o.pauses ?? [400, 1500], pictures = new Map<string, Promise<string | null>>();
  let last: string | null = null;

  async function send(method: string, path: string, init: { headers?: Record<string, string>; body?: BodyInit }, signal?: AbortSignal): Promise<Response> {
    let fresh = false;
    for (let n = 0; ; n++) {
      signal?.throwIfAborted();
      const token = await o.token(fresh);
      let res: Response | null = null;
      try {
        const patience = AbortSignal.timeout(o.patience ?? 12_000);
        res = await go(`/api${path}`, { method, ...init, headers: { ...init.headers, "x-rally-client": CLIENT_VERSION, ...(token && { authorization: `Bearer ${token}` }) }, signal: signal ? AbortSignal.any([signal, patience]) : patience });
      } catch { signal?.throwIfAborted(); }
      if (res && res.status !== 502 && res.status !== 503 && res.status !== 504) {
        last = res.headers.get("x-rally-req") ?? last;
        const least = res.headers.get("x-rally-min-client");
        if (least && older(CLIENT_VERSION, least)) o.onTooOld();
        if (res.ok) return res;
        const body = await res.json().catch(() => null) as { error?: { code: string; say: string; detail?: unknown }; reqId?: string } | null;
        const refused = new Refused(body?.error?.code ?? "unavailable", body?.error?.say ?? "Something went wrong on our side. Nothing you did.", res.status, body?.reqId ?? res.headers.get("x-rally-req"), body?.error?.detail);
        // A sign-in lasts an hour; the phone may only find out by being told.
        if (refused.code === "signed_out" && token && !fresh) { fresh = true; continue; }
        if (refused.code === "signed_out") o.onSignedOut();
        throw refused;
      }
      if (n >= pauses.length) throw new Unreachable();
      await wait(pauses[n]!, signal);
    }
  }
  const json = async <T>(res: Promise<Response>) => (await res).json() as Promise<T>;
  return {
    get: (path, signal) => json(send("GET", path, {}, signal)),
    post: (path, body = {}, how = {}) => json(send("POST", path, { headers: { "content-type": "application/json", "idempotency-key": how.key ?? newKey() }, body: JSON.stringify(body) }, how.signal)),
    upload: (path, bytes, type, signal) => json(send("POST", path, { headers: { "content-type": type, "idempotency-key": newKey() }, body: bytes as BodyInit }, signal)),
    photo(path) {
      const at = path.replace(/^\/api/, "");
      let p = pictures.get(at);
      if (!p) { p = send("GET", at, {}).then(async (r) => URL.createObjectURL(await r.blob())).catch(() => { pictures.delete(at); return null; }); pictures.set(at, p); }
      return p;
    },
    lastRequest: () => last,
  };
}
