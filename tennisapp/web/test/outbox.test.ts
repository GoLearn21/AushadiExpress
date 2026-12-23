import { describe, expect, it } from "vitest";
import { api } from "../src/api.js";
import { inMemory, outbox } from "../src/outbox.js";

type Sent = { path: string; key: string; body: string; token: string };
/** The real outbox and the real client, over a network that answers as it is told. */
function phone() {
  const sent: Sent[] = [], net = { answer: (_: Sent): Response | Promise<Response> => Response.json({ state: "awaiting_countersign" }) };
  let who: string | null = "ada", now = 0;
  const client = api({ token: async () => who, onSignedOut() {}, onTooOld() {}, pauses: [], fetch: async (url, init) => {
    const h = new Headers(init!.headers), it = { path: String(url), key: h.get("idempotency-key")!, body: String(init!.body), token: h.get("authorization")! };
    sent.push(it);
    return Promise.race([net.answer(it), new Promise<never>((_, no) => init!.signal!.addEventListener("abort", () => no(init!.signal!.reason)))]);
  } });
  const box = outbox({ api: client, who: () => who, store: Promise.resolve(inMemory()), now: () => now });
  const score = (matchId: string, games = 6) => box.put({ matchId, path: `/v1/matches/${matchId}/score`, body: { score: { outcome: "completed", sets: [[games, 4]] } }, name: "Maya", words: `${games}–4` });
  return { sent, net, box, score, as: (x: string | null) => { who = x; }, later: (ms: number) => { now += ms; } };
}
const nothing = () => { throw new TypeError("no signal"); };
const no = (status: number, code: string, say: string) => Response.json({ error: { code, say }, reqId: "R1" }, { status });

describe("scores waiting to be sent", () => {
  it("sends the same key and the same bytes until there is an answer, then never again", async () => {
    const { sent, net, box, score } = phone();
    net.answer = nothing;
    await score("m1"); await box.flush();
    expect(await box.list()).toMatchObject([{ matchId: "m1", words: "6–4", refused: null }]);
    net.answer = () => Response.json({});
    await box.flush(); await box.flush();
    expect(await box.list()).toEqual([]);
    expect(new Set(sent.map((s) => `${s.path} ${s.key} ${s.body}`)).size).toBe(1);
    expect(sent[0]!.body).toBe('{"score":{"outcome":"completed","sets":[[6,4]]}}');
    expect(sent).toHaveLength(3);
  });
  it("goes in the order they were entered", async () => {
    const { sent, net, box, score } = phone();
    net.answer = nothing;
    await score("m2"); await score("m1"); await box.flush();
    sent.length = 0; net.answer = () => Response.json({});
    await box.flush();
    expect(sent.map((s) => s.path)).toEqual(["/api/v1/matches/m2/score", "/api/v1/matches/m1/score"]);
  });
  it("stops at a no and keeps it with the reason, without holding up the others", async () => {
    const { sent, net, box, score } = phone();
    net.answer = (s) => (s.path.includes("m1") ? no(409, "score_reversed", "Check whose games are whose.") : Response.json({}));
    await score("m1"); await score("m2"); await box.flush(); await box.flush();
    expect(await box.list()).toMatchObject([{ matchId: "m1", refused: { code: "score_reversed", say: "Check whose games are whose." } }]);
    expect(sent).toHaveLength(2);
  });
  it("keeps trying when the trouble is ours, and remembers the request number", async () => {
    const { net, box, score } = phone();
    net.answer = () => no(500, "unavailable", "Something went wrong on our side.");
    await score("m1"); await box.flush();
    expect(await box.list()).toMatchObject([{ refused: null, reqId: "R1", late: false }]);
    net.answer = () => Response.json({});
    await box.flush();
    expect(await box.list()).toEqual([]);
  });
  it("says so after a day of trying, and never drops it", async () => {
    const { net, box, score, later } = phone();
    net.answer = nothing;
    await score("m1"); later(24 * 3_600_000); await box.flush();
    expect(await box.list()).toMatchObject([{ words: "6–4", late: true }]);
  });
  it("a corrected score takes the place of the one still waiting", async () => {
    const { sent, net, box, score } = phone();
    net.answer = nothing;
    await score("m1", 6); await score("m1", 7); await box.flush();
    sent.length = 0; net.answer = () => Response.json({});
    await box.flush();
    expect(sent.map((s) => s.body)).toEqual(['{"score":{"outcome":"completed","sets":[[7,4]]}}']);
  });
  it("is never sent, or shown, under another sign-in, and goes when its owner is back", async () => {
    const { sent, net, box, score, as } = phone();
    net.answer = nothing;
    await score("m1"); await box.flush();
    sent.length = 0; net.answer = () => Response.json({});
    as("bo"); await box.flush();
    expect(await box.list()).toEqual([]);
    as(null); await box.flush();
    expect(sent).toEqual([]);
    as("ada"); await box.flush();
    expect(sent.map((s) => s.token)).toEqual(["Bearer ada"]);
  });
  it("signing out stops one that is on its way", async () => {
    const { net, box, score, as } = phone();
    let began!: () => void; const started = new Promise<void>((ok) => { began = ok; });
    net.answer = () => { began(); return new Promise(() => {}); };
    await score("m1"); await started;
    box.stop(); as("bo"); await box.flush();
    as("ada");
    expect(await box.list()).toHaveLength(1);
  });
});
