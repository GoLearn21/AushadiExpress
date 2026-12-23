import type { Sent } from "../providers.js";

export type Fetch = typeof globalThis.fetch;
export const PATIENCE_MS = 8_000;

/**
 * One request that sends one message. An error names the provider and its code and nothing else:
 * providers quote phone numbers and addresses back, and those must not reach a log or a row.
 */
export async function deliver(fetch: Fetch, provider: string, url: string, init: RequestInit, o: {
  idOf(res: Response, body: Record<string, unknown>): unknown;
  /** The person can't be reached this way again. */
  gone?(status: number, code: unknown): boolean;
}): Promise<Sent> {
  try {
    const res = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(PATIENCE_MS), ...init });
    const body = (await res.json().catch(() => null) ?? {}) as Record<string, unknown>;
    if (res.ok) { const id = o.idOf(res, body); return { ok: true, id: typeof id === "string" ? id : null }; }
    const code = /^\w{1,40}$/.exec(String(body.code ?? body.name ?? ""))?.[0];
    return { ok: false, gone: o.gone?.(res.status, body.code) ?? false, retry: res.status === 408 || res.status === 429 || res.status >= 500, error: [provider, res.status, code].filter(Boolean).join(" ") };
  } catch (e) {
    return { ok: false, gone: false, retry: true, error: `${provider} ${e instanceof Error ? e.name : "failed"}` };
  }
}
