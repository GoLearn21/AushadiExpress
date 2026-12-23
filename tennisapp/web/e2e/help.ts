/** What every browser test starts from: signed-in people, and a way to set the scene the slow parts would. */
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
export { expect };

export type Member = {
  id: string; name: string; email: string; token: string;
  /** Their phone, already signed in. */
  page: Page;
  post<T = any>(path: string, body?: object): Promise<T>;
  get<T = any>(path: string): Promise<T>;
};
export type Stack = {
  control<T = any>(what: "code" | "session" | "time" | "heard" | "down" | "job", body?: object): Promise<T>;
  sql<T = any>(text: string, ...values: unknown[]): Promise<T[]>;
  /** Someone who has joined, with a phone of their own already signed in. */
  member(name: string, over?: object): Promise<Member>;
  /** A phone nobody has signed in on. */
  phone(): Promise<Page>;
  /** A match both agreed to, three days from now. `over` sets any column. */
  match(a: Member, b: Member, over?: Record<string, unknown>): Promise<string>;
};

let n = 0;
const HOUR = 3_600_000;

export const test = base.extend<{ rally: Stack }>({
  rally: async ({ browser, baseURL, contextOptions }, use) => {
    const open: BrowserContext[] = [];
    const send = async (method: string, path: string, headers: Record<string, string>, body?: object) => {
      const r = await fetch(`${baseURL}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body && { body: JSON.stringify(body) }) });
      const out = await r.json();
      if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(out)}`);
      return out;
    };
    const as = (method: string, path: string, token: string, body?: object) => send(method, `/api${path}`, { authorization: `Bearer ${token}`, "idempotency-key": crypto.randomUUID() }, body);
    const control: Stack["control"] = (what, body = {}) => send("POST", `/__test/${what}`, {}, body);
    const sql: Stack["sql"] = (text, ...values) => send("POST", "/__test/sql", {}, { text, values });
    const context = async () => { const c = await browser.newContext(contextOptions); open.push(c); return c; };

    await use({
      control, sql,
      phone: async () => (await context()).newPage(),
      async member(name, over = {}) {
        const email = `${name.toLowerCase()}-${process.pid}-${++n}-${Math.random().toString(36).slice(2, 7)}@example.test`;
        const session = await control("session", { email }), token = session.access_token as string;
        const { playerId } = await as("POST", "/v1/join", token, { marketId: "riverside", homeFacilityId: "riverside-river", firstName: name, adult: true, band: "solid", yearsAway: "none", ...over });
        const c = await context();
        // Only the first time, so signing out in a test really signs out.
        await c.addInitScript((s) => { if (localStorage.getItem("e2e-was")) return; localStorage.setItem("e2e-was", "1"); localStorage.setItem("rally-session", s); }, JSON.stringify(session));
        return { id: playerId, name, email, token, page: await c.newPage(), post: (path, body = {}) => as("POST", path, token, body), get: (path) => as("GET", path, token) };
      },
      async match(a, b, over = {}) {
        const id = `e-${process.pid}-${++n}`, start = Math.ceil(Date.now() / (HOUR / 2)) * (HOUR / 2) + 72 * HOUR;
        const row = {
          id, market_id: "riverside", a_id: a.id, b_id: b.id, facility_id: "riverside-river", starts_at: new Date(start).toISOString(), minutes: 90, source: "talk", state: "scheduled",
          answer_by: new Date(start - 24 * HOUR).toISOString(), origin_req_id: "e2e", created_at: new Date().toISOString(), ...over,
        };
        await sql(`insert into match (${Object.keys(row).join(", ")}) values (${Object.keys(row).map((_, i) => `$${i + 1}`).join(", ")})`, ...Object.values(row));
        return id;
      },
    });
    for (const c of open) await c.close();
  },
});
