import { createECDH } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Providers, Sent } from "../src/providers.js";
import { harness, TUESDAY, type Person } from "./harness.js";

/** Stand-ins for the outside world: they write down what they were asked and answer what the test says. */
type Post = { via: string; to: string; text: string; urgent?: boolean };
let posts: Post[] = [], answer: (p: Post) => Sent | Promise<Sent>, beats = 0;
const post = async (p: Post) => { posts.push(p); return answer(p); };
const providers: Partial<Providers> = {
  push: { publicKey: "the-public-key", send: (to, payload, urgent) => post({ via: "push", to: to.endpoint, text: payload, urgent }) },
  sms: { send: (to, text) => post({ via: "sms", to, text }) },
  email: { send: (to, subject, body) => post({ via: "email", to, text: `${subject}|${body}` }) },
  operator: { send: (title, body, urgent) => post({ via: "operator", to: "operator", text: `${title}|${body}`, urgent }) },
  listeners: [{ name: "Groq", hear: async () => ({ text: "hello" }) }],
  heartbeat: async () => { beats++; }, webUrl: "https://rally.test",
};
const h = await harness(providers);
await h.market();

const no = (over: Partial<Extract<Sent, { ok: false }>>): Sent => ({ ok: false, gone: false, retry: false, error: "said no", ...over });
let n = 0;
/** A row as `notify` writes it. */
const row = async (to: Person | "operator", over: Record<string, unknown> = {}) => {
  const id = `n${String(++n).padStart(4, "0")}`;
  await h.sql`insert into notification_delivery ${h.sql({ id, market_id: "riverside", player_id: to === "operator" ? null : to.id, channel: to === "operator" ? "operator" : "email", template: "ask_declined",
    params: h.sql.json({ name: "Bo" }), link: "/match/m1", next_try_at: h.now, origin_req_id: "REQ1", created_at: h.now, ...over })}`;
  return id;
};
const state = async (id: string) => (await h.sql`select state, channel, attempts, provider_id, error, sent_at from notification_delivery where id = ${id}`)[0]!;
const drain = () => h.runJob("send_messages");
const later = (minutes: number) => h.setTime(new Date(h.now.getTime() + minutes * 60_000).toISOString());

const p256dh = (() => { const k = createECDH("prime256v1"); k.generateKeys(); return k.getPublicKey("base64url"); })();
const device = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh, auth: "AAAAAAAAAAAAAAAAAAAAAA" } });
const PHONE = "+12125550123";
const textable = (p: Person, phone = PHONE) => p.post("/v1/me/phone", { phone, smsOk: true, version: 1 });

beforeEach(async () => {
  await h.sql`delete from notification_delivery`; await h.sql`delete from domain_event`;
  h.setTime(TUESDAY); posts = []; beats = 0; answer = () => ({ ok: true, id: "id-1" });
});

describe("sending (ticket 09)", () => {
  it("sends each row once, with a link, and remembers the provider's id", async () => {
    const ada = await h.player("Ada");
    await h.sql`update player set email = 'ada@example.test' where id = ${ada.id}`;
    const id = await row(ada);
    later(1);
    expect(await drain()).toBe(1);
    expect(posts).toEqual([{ via: "email", to: "ada@example.test", text: "Bo can't make it|Want me to find someone else?\n\nhttps://rally.test/match/m1" }]);
    expect(await state(id)).toMatchObject({ state: "sent", provider_id: "id-1", attempts: 1, sent_at: h.now });
    expect(await h.events("message_sent")).toMatchObject([{ player_id: ada.id, req_id: "REQ1", props: { channel: "email", template: "ask_declined", lag_ms: 60_000 } }]);
    expect(await drain()).toBe(0);
    expect(posts.length).toBe(1);
  });
  it("sends nothing twice when two clocks tick together", async () => {
    const ada = await h.player("Ada");
    for (let i = 0; i < 30; i++) await row(ada, { link: `/match/m${i}` });
    const [one, two] = await Promise.all([drain(), drain()]);
    expect(one + two).toBe(30);
    expect(new Set(posts.map((p) => p.text)).size).toBe(30);
    expect(posts.length).toBe(30);
  });
  it("holds no transaction while it waits on a provider", async () => {
    await row(await h.player("Ada"));
    let waiting: readonly unknown[] = [1];
    answer = async () => { waiting = await h.sql`select 1 from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'`; return { ok: true, id: null }; };
    expect(await drain()).toBe(1);
    expect(waiting).toEqual([]);
  });
  it("shows up in the Player's timeline under the request that caused it", async () => {
    const ada = await h.player("Ada");
    await row(ada);
    await drain();
    const seen = await h.sql`select kind, what from player_timeline where player_id = ${ada.id} and req_id = 'REQ1' order by kind`;
    expect(seen.map((x) => `${x.kind} ${x.what}`)).toEqual(["event message_sent", "message ask_declined (email, sent)"]);
  });
  it("leaves out someone who has left", async () => {
    const ada = await h.player("Ada"), id = await row(ada);
    await h.sql`update player set deleted_at = ${h.now} where id = ${ada.id}`;
    expect(await drain()).toBe(0);
    expect([(await state(id)).state, posts]).toEqual(["skipped", []]);
  });
});

describe("when a provider says no", () => {
  it("tries again after 1, 5 and 30 minutes, then says it failed", async () => {
    const ada = await h.player("Ada"), id = await row(ada);
    answer = () => no({ retry: true, error: "email 503" });
    const tries = async () => { await drain(); return posts.length; };
    expect(await tries()).toBe(1);
    expect(await state(id)).toMatchObject({ state: "queued", error: "email 503" });
    later(0.9); expect(await tries()).toBe(1);
    later(0.1); expect(await tries()).toBe(2);
    later(4.9); expect(await tries()).toBe(2);
    later(0.1); expect(await tries()).toBe(3);
    later(29); expect(await tries()).toBe(3);
    later(1); expect(await tries()).toBe(4);
    expect(await state(id)).toMatchObject({ state: "failed", attempts: 4 });
    expect(await h.events("message_failed")).toMatchObject([{ player_id: ada.id, props: { channel: "email", template: "ask_declined", attempts: 4 } }]);
    later(60); expect(await tries()).toBe(4);
  });
  it("doesn't try again when it never will work", async () => {
    const id = await row(await h.player("Ada"));
    answer = () => no({ error: "email 422" });
    await drain();
    expect(await state(id)).toMatchObject({ state: "failed", attempts: 1, error: "email 422" });
  });
  it("survives a provider blowing up, and keeps what it said to itself", async () => {
    const id = await row(await h.player("Ada")), other = await row("operator");
    answer = (p) => { if (p.via === "email") throw new TypeError("ada@example.test"); return { ok: true, id: null }; };
    expect(await drain()).toBe(1);
    expect(await state(id)).toMatchObject({ state: "failed", error: "TypeError" });
    expect((await state(other)).state).toBe("sent");
  });
  it("picks up a message whose sender died, after 5 minutes, but not for ever", async () => {
    const ada = await h.player("Ada");
    const id = await row(ada, { state: "sending", attempts: 1, next_try_at: "2026-12-22T15:05:00Z" }), cursed = await row(ada, { state: "sending", attempts: 4, next_try_at: "2026-12-22T15:05:00Z" });
    later(4);
    expect(await drain()).toBe(0);
    later(1);
    expect(await drain()).toBe(1);
    expect([(await state(id)).state, (await state(cursed)).state]).toEqual(["sent", "failed"]);
  });
});

describe("another way round", () => {
  it("goes from a phone that's gone to a text, once, and forgets the phone", async () => {
    const ada = await h.player("Ada");
    await textable(ada);
    await ada.post("/v1/push/subscribe", device("old"));
    const id = await row(ada, { channel: "web_push" });
    answer = (p) => p.via === "push" ? no({ gone: true, error: "push 410" }) : { ok: true, id: "SM1" };
    expect(await drain()).toBe(0);
    expect(await state(id)).toMatchObject({ state: "queued", channel: "sms" });
    expect(await drain()).toBe(1);
    expect(posts.map((p) => p.via)).toEqual(["push", "sms"]);
    expect((await h.sql`select gone_at from push_subscription where player_id = ${ada.id}`)[0]!.gone_at).toEqual(h.now);
    expect(await h.events("message_failed")).toEqual([]);
  });
  it("goes to email when they don't take texts", async () => {
    const ada = await h.player("Ada");
    await ada.post("/v1/me/phone", { phone: PHONE, smsOk: false, version: 1 });
    await ada.post("/v1/push/subscribe", device("older"));
    await row(ada, { channel: "web_push" });
    answer = (p) => p.via === "push" ? no({ gone: true }) : { ok: true, id: null };
    await drain(); await drain();
    expect(posts.map((p) => p.via)).toEqual(["push", "email"]);
  });
  it("reaches every phone they use, and counts it sent if one gets it", async () => {
    const ada = await h.player("Ada");
    await ada.post("/v1/push/subscribe", device("gone")); await ada.post("/v1/push/subscribe", device("good"));
    const id = await row(ada, { channel: "web_push", urgent: true });
    answer = (p) => p.to.endsWith("gone") ? no({ gone: true }) : { ok: true, id: null };
    expect(await drain()).toBe(1);
    expect((await state(id)).state).toBe("sent");
    expect(posts.find((p) => p.to.endsWith("good"))).toMatchObject({ urgent: true });
    expect(JSON.parse(posts[0]!.text)).toEqual({ title: "Bo can't make it", body: "Want me to find someone else?", link: "/match/m1" });
    await row(ada, { channel: "web_push" });
    await drain();
    expect(posts.slice(2).map((p) => p.to)).toEqual(["https://fcm.googleapis.com/fcm/send/good"]);
  });
  it("takes STOP for an answer", async () => {
    const ada = await h.player("Ada");
    await textable(ada);
    const id = await row(ada, { channel: "sms" });
    later(1);
    answer = (p) => p.via === "sms" ? no({ gone: true, error: "sms 400 21610" }) : { ok: true, id: null };
    await drain();
    expect((await ada.get("/v1/me")).body.smsOk).toBe(false);
    expect((await ada.get("/v1/consent")).body.consents.find((c: any) => c.kind === "sms")).toMatchObject({ agreed: false });
    await drain();
    expect(await state(id)).toMatchObject({ state: "sent", channel: "email" });
  });
  it("doesn't turn off a new number because the old one said STOP", async () => {
    const ada = await h.player("Ada");
    await textable(ada);
    await row(ada, { channel: "sms" });
    answer = async () => { await textable(ada, "+13125550199"); return no({ gone: true }); };
    await drain();
    expect((await ada.get("/v1/me")).body).toMatchObject({ phone: "+13125550199", smsOk: true });
  });
});

describe("texts", () => {
  it("say how to stop the first time after someone agrees, and not again", async () => {
    const ada = await h.player("Ada");
    await textable(ada);
    const send = async () => { later(1); await row(ada, { channel: "sms" }); await drain(); return posts.at(-1); };
    const words = "Rally: Bo can't make it. Want me to find someone else? https://rally.test/match/m1";
    expect(await send()).toEqual({ via: "sms", to: PHONE, text: `${words}\nReply STOP to opt out.` });
    expect((await send())!.text).toBe(words);
    await textable(ada, "+13125550199");
    expect(await send()).toEqual({ via: "sms", to: "+13125550199", text: `${words}\nReply STOP to opt out.` });
  });
});

describe("the right moment", () => {
  it.each([
    ["8:59 pm", "2026-12-23T01:59:00Z", 1], ["9 pm", "2026-12-23T02:00:00Z", 0], ["7:59 am", "2026-12-23T12:59:00Z", 0], ["8 am", "2026-12-23T13:00:00Z", 1],
    ["7:59 am after the clocks go forward", "2027-03-14T11:59:00Z", 0], ["8 am after the clocks go forward", "2027-03-14T12:00:00Z", 1],
  ])("at %s local", async (_, at, sent) => {
    h.setTime(at);
    await row(await h.player("Ada"));
    expect(await drain()).toBe(sent);
  });
  it("lets through at night what can't wait, and anything for the Operator", async () => {
    h.setTime("2026-12-23T05:00:00Z");
    const ada = await h.player("Ada");
    await row(ada); await row(ada, { urgent: true, template: "match_cancelled", params: h.sql.json({ name: "Bo", when: "tomorrow, 8 am" }) });
    await row("operator", { urgent: true, template: "op_report", params: h.sql.json({ severity: "page_now", category: "in_danger", report: "R1" }), link: "/operator" });
    expect(await drain()).toBe(2);
    expect(posts.map((p) => p.text).sort()).toEqual(["Bo had to cancel|tomorrow, 8 am is off. Nothing you did. Want another one?\n\nhttps://rally.test/match/m1", "Report: page_now|in_danger, R1\n\nhttps://rally.test/operator"]);
    h.setTime("2026-12-23T13:00:00Z");
    expect(await drain()).toBe(1);
  });
  it("never sends what no longer helps", async () => {
    const ada = await h.player("Ada");
    const old = { created_at: "2026-12-22T08:59:00Z" }, name = h.sql.json({ name: "Bo", when: "today, 6 pm", by: "8 pm", minutes: 10 });
    const late = await Promise.all(["confirm_please", "running_late", "rain_likely"].map((template) => row(ada, { template, params: name, ...old })));
    const kept = await row(ada, old), recent = await row(ada, { template: "running_late", params: name, created_at: "2026-12-22T09:01:00Z" });
    expect(await drain()).toBe(2);
    expect((await Promise.all([...late, kept, recent].map(state))).map((s) => s.state)).toEqual(["skipped", "skipped", "skipped", "sent", "sent"]);
  });
  it("says nothing in the morning about an ask that ended overnight", async () => {
    h.setTime("2026-12-23T03:00:00Z");
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    const ask = async (id: string) => {
      await h.sql`insert into match ${h.sql({ id, market_id: "riverside", a_id: ada.id, b_id: bo.id, facility_id: "riverside-river", starts_at: "2026-12-26T15:00:00Z", minutes: 90, source: "talk", state: "asked",
        answer_by: "2026-12-24T03:00:00Z", origin_req_id: "REQ1", created_at: h.now })}`;
      return row(bo, { template: "asked_to_play", params: h.sql.json({ name: "Ada", when: "Saturday, 10 am", court: "Riverside Courts" }), link: `/match/${id}` });
    };
    const open = await ask("ask-1");
    h.setTime("2026-12-23T13:00:00Z");
    expect(await drain()).toBe(1);
    h.setTime("2026-12-24T03:00:00Z");
    const ended = await ask("ask-2");
    expect((await bo.post("/v1/people/block", { matchId: "ask-2" })).status).toBe(200);
    h.setTime("2026-12-24T13:00:00Z");
    expect(await drain()).toBe(0);
    expect([(await state(open)).state, (await state(ended)).state]).toEqual(["sent", "skipped"]);
  });
});

describe("turning on notifications", () => {
  it("gives the key, saves the phone once, and tells us", async () => {
    const ada = await h.player("Ada");
    expect((await ada.get("/v1/push/key")).body).toEqual({ key: "the-public-key" });
    expect((await ada.post("/v1/push/subscribe", device("a1"))).status).toBe(200);
    expect((await ada.post("/v1/push/subscribe", device("a1"))).status).toBe(200);
    expect(await h.events("push_enabled")).toMatchObject([{ player_id: ada.id }]);
  });
  it("gives a shared phone to whoever signed in last", async () => {
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    await ada.post("/v1/push/subscribe", device("family")); await bo.post("/v1/push/subscribe", device("family"));
    expect((await h.sql`select player_id from push_subscription where endpoint = ${device("family").endpoint} and gone_at is null`).map((x) => x.player_id)).toEqual([bo.id]);
  });
  it("keeps the five newest phones", async () => {
    const ada = await h.player("Ada");
    for (const x of [1, 2, 3, 4, 5, 6]) { later(1); await ada.post("/v1/push/subscribe", device(`many-${x}`)); }
    const kept = await h.sql`select endpoint from push_subscription where player_id = ${ada.id} and gone_at is null order by endpoint`;
    expect(kept.map((x) => x.endpoint.slice(-6))).toEqual(["many-2", "many-3", "many-4", "many-5", "many-6"]);
  });
  it.each([
    "http://fcm.googleapis.com/fcm/send/a", "https://169.254.169.254/latest", "https://evil.test/fcm.googleapis.com", "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com:8443/x", "https://me@fcm.googleapis.com/x", "file:///etc/passwd", "not a link",
  ])("won't be sent to %s", async (endpoint) => {
    const r = await (await h.player("Ada")).post("/v1/push/subscribe", { ...device("x"), endpoint });
    expect([r.status, r.body.error.code]).toEqual([400, "bad_input"]);
  });
  it("takes the other browsers' services, and only real keys", async () => {
    const ada = await h.player("Ada");
    for (const at of ["https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) expect((await ada.post("/v1/push/subscribe", { ...device("x"), endpoint: at })).status).toBe(200);
    for (const keys of [{ p256dh: "B".repeat(87), auth: "A".repeat(22) }, { p256dh, auth: "short" }, { p256dh }]) expect((await ada.post("/v1/push/subscribe", { ...device("x"), keys })).status).toBe(400);
  });
});

describe("a phone number (ticket 09)", () => {
  it("is saved with whether we may text it, and the words they agreed to", async () => {
    const ada = await h.player("Ada");
    expect((await textable(ada)).status).toBe(200);
    expect((await ada.get("/v1/me")).body).toMatchObject({ phone: PHONE, smsOk: true });
    expect(await h.events("consent_given")).toMatchObject([{ player_id: ada.id, props: { kind: "sms", version: 1, agreed: true } }]);
    later(1);
    await ada.post("/v1/me/phone", { phone: null, smsOk: false, version: 1 });
    expect((await ada.get("/v1/me")).body).toMatchObject({ phone: null, smsOk: false });
  });
  it.each(["2125550123", "+442071234567", "+11125550123", "+1212555012", "+12125550123;x"])("must be a US number, not %s", async (phone) => {
    expect((await textable(await h.player("Ada"), phone)).body.error.code).toBe("bad_input");
  });
  it("is needed before we may text", async () => {
    const ada = await h.player("Ada");
    expect((await ada.post("/v1/me/phone", { phone: null, smsOk: true, version: 1 })).status).toBe(400);
    expect((await ada.post("/v1/consent", { kind: "sms", version: 1, agreed: true })).status).toBe(400);
  });
  it("is never written to a log", () => { expect(JSON.stringify(h.logs)).not.toContain("2125550123"); });
});

describe("agreeing (ticket 33)", () => {
  const about = async (p: Person, kind: string) => (await p.get("/v1/consent")).body.consents.find((c: any) => c.kind === kind);
  it("asks, remembers every answer, and never edits one", async () => {
    const ada = await h.player("Ada");
    expect(await about(ada, "hosted_listening")).toEqual({ kind: "hosted_listening", version: 1, agreed: null, at: null, ask: true,
      words: "Rally is an automated voice, not a person. When you talk, the sound goes to Groq to be turned into words. We never keep the sound. You can always type or tap instead." });
    await ada.post("/v1/consent", { kind: "hosted_listening", version: 1, agreed: true });
    later(1);
    await ada.post("/v1/consent", { kind: "hosted_listening", version: 1, agreed: false });
    expect(await about(ada, "hosted_listening")).toMatchObject({ agreed: false, at: "2026-12-22T15:01:00.000Z", ask: false });
    expect((await h.sql`select agreed from consent where player_id = ${ada.id} order by at`).map((x) => x.agreed)).toEqual([true, false]);
  });
  it("asks again when the words have changed", async () => {
    const ada = await h.player("Ada");
    await h.sql`insert into consent ${h.sql({ id: "c-old", player_id: ada.id, kind: "terms", version: 0, agreed: true, at: h.now })}`;
    expect(await about(ada, "terms")).toMatchObject({ agreed: true, ask: true });
  });
  it("never listens on an old yes", async () => {
    const ada = await h.player("Ada");
    await h.sql`insert into consent ${h.sql({ id: "c-older", player_id: ada.id, kind: "hosted_listening", version: 0, agreed: true, at: h.now })}`;
    expect((await ada.upload("/v1/talk/listen", new Uint8Array(100), "audio/wav")).body.error.code).toBe("no_consent");
  });
  it("asks about listening only once it can say who listens", async () => {
    const ada = await h.player("Ada"), { listeners } = h.deps.providers;
    h.deps.providers.listeners = [];
    try {
      expect(await about(ada, "hosted_listening")).toMatchObject({ agreed: null, ask: false });
      expect((await ada.post("/v1/consent", { kind: "hosted_listening", version: 1, agreed: true })).body.error.code).toBe("unavailable");
    } finally { h.deps.providers.listeners = listeners; }
    expect(await about(ada, "hosted_listening")).toMatchObject({ agreed: null, ask: true });
  });
  it("can't agree to words that don't exist yet", async () => {
    expect((await (await h.player("Ada")).post("/v1/consent", { kind: "terms", version: 2, agreed: true })).body.error.code).toBe("bad_input");
  });
  it("turns texts off and on", async () => {
    const ada = await h.player("Ada");
    await textable(ada); later(1);
    await ada.post("/v1/consent", { kind: "sms", version: 1, agreed: false });
    expect((await ada.get("/v1/me")).body).toMatchObject({ phone: PHONE, smsOk: false });
  });
});

describe("someone who leaves at that very moment", () => {
  it.each([
    ["phone number", "/v1/me/phone", { phone: PHONE, smsOk: true, version: 1 }],
    ["push subscription", "/v1/push/subscribe", device("leaving")],
    ["answer", "/v1/consent", { kind: "terms", version: 1, agreed: true }],
  ])("leaves no %s behind", async (_, path, body) => {
    const ada = await h.player("Ada"), stop = new Error("let go");
    let late: Promise<{ status: number }>;
    // Holding their key keeps the request waiting, after it knows who they are and before it writes.
    await h.sql.begin(async (tx) => {
      await tx`insert into idempotency ${tx({ actor: ada.subject, key: "held-key-1", capability: "x", request_hash: "x", at: h.now })}`;
      late = ada.post(path, body, "held-key-1");
      while (!(await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length);
      expect((await ada.post("/v1/me/delete", { sure: true })).status).toBe(200);
      throw stop;
    }).catch((e) => { if (e !== stop) throw e; });
    expect((await late!).status).toBe(403);
    expect(await h.sql`select phone, (select count(*)::int from push_subscription where player_id = p.id) as pushes, (select count(*)::int from consent where player_id = p.id) as answers from player p where id = ${ada.id}`)
      .toEqual([{ phone: null, pushes: 0, answers: 0 }]);
  });
});

describe("the list in the app", () => {
  it("has the last 30 days in words, newest first, and nobody else's", async () => {
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    const name = h.sql.json({ name: "Bo", minutes: 10 });
    const a = await row(ada, { created_at: "2026-12-21T23:00:00Z", state: "failed" }), b = await row(ada, { created_at: "2026-12-01T15:00:00Z", template: "running_late", params: name });
    await row(ada, { created_at: "2026-11-22T14:00:00Z" }); await row(ada, { state: "skipped" }); await row(bo);
    expect((await ada.get("/v1/messages")).body).toEqual({ messages: [
      { id: a, title: "Bo can't make it", body: "Want me to find someone else?", link: "/match/m1", at: "2026-12-21T23:00:00.000Z", when: "yesterday, 6 pm" },
      { id: b, title: "Bo is running late", body: "About 10 minutes.", link: "/match/m1", at: "2026-12-01T15:00:00.000Z", when: "Dec 1" },
    ] });
  });
});

describe("the heartbeat (ticket 04)", () => {
  it("is felt only when every job went well", async () => {
    await h.tick();
    expect(beats).toBe(1);
    await h.sql`alter table push_subscription rename gone_at to elsewhere`;
    const r = await h.tick();
    await h.sql`alter table push_subscription rename elsewhere to gone_at`;
    expect([r.status, r.body.ran.filter((j: any) => j.error).map((j: any) => j.job)]).toEqual([200, ["send_messages"]]);
    expect(beats).toBe(1);
  });
});
