/** Each provider against a real HTTP server standing in for theirs: what we ask for, and what we make of the answer. */
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import webpush from "web-push";
import { providersFrom } from "../src/config.js";
import { nationalWeather } from "../src/providers/weather.js";

type Got = { method: string; path: string; headers: IncomingHttpHeaders; body: Buffer };
let got: Got[] = [], reply: (r: Got) => { status: number; body?: unknown; headers?: Record<string, string> } | "silence" = () => ({ status: 200, body: {} });
const server = createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (d: Buffer) => parts.push(d)).on("end", () => {
    const r = { method: req.method!, path: req.url!, headers: req.headers, body: Buffer.concat(parts) }, a = reply(r);
    got.push(r);
    if (a !== "silence") res.writeHead(a.status, { "content-type": "application/json", ...a.headers }).end(JSON.stringify(a.body ?? {}));
  });
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const here = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
afterAll(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => { got = []; });

/** Sends any https request to our server, keeping the intended host as the first part of the path. */
const local = (impatient = false): typeof fetch => (url, init) => {
  if (!init?.signal) throw new Error("a request with no time limit");
  return fetch(String(url).replace(/^https:\//, here), { ...init, ...(impatient && { signal: AbortSignal.timeout(40) }) });
};
const vapid = webpush.generateVAPIDKeys();
const ENV = {
  TWILIO_ACCOUNT_SID: "AC1", TWILIO_API_KEY: "SK1", TWILIO_API_SECRET: "hush", TWILIO_SENDER: "+12125550100",
  RESEND_API_KEY: "re_hush", EMAIL_FROM: "Rally <hi@rally.test>", OPERATOR_EMAIL: "op@rally.test", OPERATOR_PHONE: "+12125550199",
  VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: "mailto:hi@rally.test",
  GROQ_API_KEY: "gsk_hush", HEARTBEAT_URL: "https://beat.test/abc", WEB_URL: "https://rally.test/",
};
const p = providersFrom(ENV, local()), hurried = providersFrom(ENV, local(true));

describe("with nothing set", () => {
  it("everything that needs an account is off", () => {
    expect(providersFrom({}, local())).toMatchObject({ listeners: [], push: null, sms: null, email: null, operator: null, heartbeat: null, webUrl: null });
    expect(providersFrom({ ...ENV, TWILIO_API_SECRET: "", RESEND_API_KEY: " " }, local())).toMatchObject({ sms: null, email: null, operator: null });
    expect(providersFrom({ ...ENV, OPERATOR_EMAIL: " ", OPERATOR_PHONE: "" }, local()).operator).toBeNull();
  });
});

describe("texts", () => {
  it("posts a form with the key, and keeps the message's id", async () => {
    reply = () => ({ status: 201, body: { sid: "SM123", status: "queued" } });
    expect(await p.sms!.send("+12125550123", "Rally: Ada & Bo?")).toEqual({ ok: true, id: "SM123" });
    expect(got[0]).toMatchObject({ method: "POST", path: "/api.twilio.com/2010-04-01/Accounts/AC1/Messages.json",
      headers: { authorization: "Basic U0sxOmh1c2g=", "content-type": "application/x-www-form-urlencoded;charset=UTF-8" } });
    expect(got[0]!.body.toString()).toBe("To=%2B12125550123&From=%2B12125550100&Body=Rally%3A+Ada+%26+Bo%3F");
  });
  it("can send through a Messaging Service", async () => {
    await providersFrom({ ...ENV, TWILIO_SENDER: "MG9" }, local()).sms!.send("+12125550123", "Hi");
    expect(got[0]!.body.toString()).toBe("To=%2B12125550123&MessagingServiceSid=MG9&Body=Hi");
  });
  it.each([
    [400, 21610, { gone: true, retry: false }], [400, 21614, { gone: true, retry: false }], [400, 21602, { gone: false, retry: false }],
    [401, 20003, { gone: false, retry: false }], [429, 20429, { gone: false, retry: true }], [500, 20500, { gone: false, retry: true }],
  ])("makes sense of %i %i, without repeating the number", async (status, code, is) => {
    reply = () => ({ status, body: { code, message: "The 'To' number +12125550123 is not valid", status } });
    expect(await p.sms!.send("+12125550123", "Hi")).toEqual({ ok: false, ...is, error: `sms ${status} ${code}` });
  });
  it("gives up on a server that never answers, and will try again", async () => {
    reply = () => "silence";
    expect(await hurried.sms!.send("+12125550123", "Hi")).toEqual({ ok: false, gone: false, retry: true, error: "sms TimeoutError" });
  });
});

describe("email", () => {
  it("posts JSON with the key", async () => {
    reply = () => ({ status: 200, body: { id: "49a3" } });
    expect(await p.email!.send("ada@example.test", "Hello", "Words")).toEqual({ ok: true, id: "49a3" });
    expect(got[0]).toMatchObject({ method: "POST", path: "/api.resend.com/emails", headers: { authorization: "Bearer re_hush", "content-type": "application/json" } });
    expect(JSON.parse(got[0]!.body.toString())).toEqual({ from: "Rally <hi@rally.test>", to: ["ada@example.test"], subject: "Hello", text: "Words" });
  });
  it.each([[422, "missing_required_field", false], [403, "validation_error", false], [429, "rate_limit_exceeded", true], [503, "application_error", true]])("makes sense of %i", async (statusCode, name, retry) => {
    reply = () => ({ status: statusCode, body: { statusCode, name, message: "You can only send to ada@example.test" } });
    expect(await p.email!.send("ada@example.test", "Hello", "Words")).toEqual({ ok: false, gone: false, retry, error: `email ${statusCode} ${name}` });
  });
});

describe("a burst of email", () => {
  it("stays under the 10 a second we are allowed", async () => {
    const times: number[] = [];
    reply = () => { const t = performance.now(); times.push(t); return times.filter((x) => x > t - 1000).length > 10 ? { status: 429 } : { status: 200, body: { id: "e" } }; };
    const sent = await Promise.all(Array.from({ length: 14 }, () => p.email!.send("ada@example.test", "Hello", "Words")));
    expect(sent.filter((x) => !x.ok)).toEqual([]);
  });
});

describe("push", () => {
  const phone = createECDH("prime256v1"), auth = randomBytes(16);
  phone.generateKeys();
  const to = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: phone.getPublicKey("base64url"), auth: auth.toString("base64url") } };
  /** What a browser does with it (RFC 8291). */
  const open = (body: Buffer) => {
    const salt = body.subarray(0, 16), theirs = body.subarray(21, 86), sealed = body.subarray(86);
    const derive = (key: Uint8Array, s: Uint8Array, info: Uint8Array | string, n: number) => Buffer.from(hkdfSync("sha256", key, s, info, n));
    const ikm = derive(phone.computeSecret(theirs), auth, Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), theirs]), 32);
    const d = createDecipheriv("aes-128-gcm", derive(ikm, salt, "Content-Encoding: aes128gcm\0", 16), derive(ikm, salt, "Content-Encoding: nonce\0", 12)).setAuthTag(sealed.subarray(-16));
    return Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]).toString().replace(/\x02\0*$/, "");
  };
  it("sends something only that phone can read", async () => {
    reply = () => ({ status: 201, headers: { location: "https://fcm.googleapis.com/m/1" } });
    expect(await p.push!.send(to, '{"title":"Ada said yes"}', true)).toEqual({ ok: true, id: "https://fcm.googleapis.com/m/1" });
    expect(got[0]).toMatchObject({ method: "POST", path: "/fcm.googleapis.com/fcm/send/abc", headers: { ttl: "21600", urgency: "high", "content-encoding": "aes128gcm" } });
    expect(got[0]!.headers.authorization).toMatch(new RegExp(`^vapid t=[\\w.-]+, k=${vapid.publicKey}$`));
    const claims = JSON.parse(Buffer.from(got[0]!.headers.authorization!.split(".")[1]!, "base64url").toString());
    expect(claims).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "mailto:hi@rally.test" });
    expect(open(got[0]!.body)).toBe('{"title":"Ada said yes"}');
    expect(p.push!.publicKey).toBe(vapid.publicKey);
  });
  it.each([[404, true, false], [410, true, false], [413, false, false], [429, false, true], [502, false, true]])("makes sense of %i", async (status, gone, retry) => {
    reply = () => ({ status });
    expect(await p.push!.send(to, "{}", false)).toEqual({ ok: false, gone, retry, error: `push ${status}` });
  });
  it("won't follow a push service somewhere else", async () => {
    reply = (r) => r.path === "/elsewhere" ? { status: 200 } : { status: 307, headers: { location: "/elsewhere" } };
    expect(await p.push!.send(to, "{}", false)).toMatchObject({ ok: false });
    expect(got.map((r) => r.path)).toEqual(["/fcm.googleapis.com/fcm/send/abc"]);
  });
});

describe("the Operator", () => {
  const paths = () => got.map((r) => r.path.split("/")[1]).sort();
  it("gets an email, and a text too when it can't wait", async () => {
    reply = (r) => r.path.includes("twilio") ? { status: 201, body: { sid: "SM1" } } : { status: 200, body: { id: "e1" } };
    expect(await p.operator!.send("Score dispute", "Match 1", false)).toEqual({ ok: true, id: "e1" });
    expect(paths()).toEqual(["api.resend.com"]);
    got = [];
    expect((await p.operator!.send("Report: page_now", "in_danger, R1", true)).ok).toBe(true);
    expect(paths()).toEqual(["api.resend.com", "api.twilio.com"]);
    expect(new URLSearchParams(got.find((r) => r.path.includes("twilio"))!.body.toString()).get("Body")).toBe("Rally: Report: page_now. in_danger, R1");
  });
  it("is tried again when the text didn't get through, but not when it never will", async () => {
    reply = (r) => r.path.includes("twilio") ? { status: 503 } : { status: 200, body: { id: "e1" } };
    expect(await p.operator!.send("Report", "R1", true)).toMatchObject({ ok: false, retry: true });
    reply = (r) => r.path.includes("twilio") ? { status: 400, body: { code: 21610 } } : { status: 200, body: { id: "e1" } };
    expect(await p.operator!.send("Report", "R1", true)).toEqual({ ok: true, id: "e1" });
  });
});

describe("the weather", () => {
  const hour = (h: number, value: number | null) => ({ startTime: `2026-12-26T${h}:00:00-05:00`, endTime: `2026-12-26T${h + 1}:00:00-05:00`, probabilityOfPrecipitation: { unitCode: "wmoUnit:percent", value } });
  const service = (r: Got) => r.path === "/api.weather.gov/points/40.8,-73.9712"
    ? { status: 200, body: { properties: { forecastHourly: "https://api.weather.gov/gridpoints/OKX/33,40/forecast/hourly" } } }
    : r.path === "/api.weather.gov/gridpoints/OKX/33,40/forecast/hourly" ? { status: 200, body: { properties: { periods: [hour(10, 20), hour(11, 75), hour(12, null)] } } } : { status: 404 };
  it("finds the hour, says who is asking without saying who we are, and asks once an hour", async () => {
    let now = 0;
    const w = nationalWeather(local(), () => now);
    reply = service;
    const chance = (at: string) => w.chanceOfRain(40.80001, -73.97123, new Date(at));
    expect(await Promise.all([chance("2026-12-26T15:59:00Z"), chance("2026-12-26T16:00:00Z"), chance("2026-12-26T17:30:00Z"), chance("2026-12-30T17:30:00Z")])).toEqual([20, 75, null, null]);
    expect(got.length).toBe(2);
    expect(got[0]!.headers["user-agent"]).toBe("rally-server");
    now = 3_599_999; await chance("2026-12-26T16:00:00Z");
    expect(got.length).toBe(2);
    now = 3_600_000; await chance("2026-12-26T16:00:00Z");
    expect(got.length).toBe(4);
  });
  it("says it doesn't know when the service is down, and asks again next time", async () => {
    const w = nationalWeather(local()), at = new Date("2026-12-26T16:00:00Z");
    reply = () => ({ status: 500 });
    expect(await w.chanceOfRain(40.8, -73.9712, at)).toBeNull();
    reply = service;
    expect(await w.chanceOfRain(40.8, -73.9712, at)).toBe(75);
  });
});

describe("listening", () => {
  const sound = new Uint8Array([82, 73, 70, 70, 0, 255]), patient = () => new AbortController().signal;
  const form = (r: Got) => new Response(new Uint8Array(r.body), { headers: { "content-type": r.headers["content-type"]! } }).formData();
  it("sends the sound with the names it might hear", async () => {
    reply = () => ({ status: 200, body: { text: " Ask Priya for Saturday. " } });
    expect(await p.listeners[0]!.hear(sound, "audio/wav", ["Oak Hill Park", "Priya"], patient())).toEqual({ text: "Ask Priya for Saturday." });
    expect(p.listeners.map((l) => l.name)).toEqual(["Groq"]);
    expect(got[0]).toMatchObject({ method: "POST", path: "/api.groq.com/openai/v1/audio/transcriptions", headers: { authorization: "Bearer gsk_hush" } });
    const { file, ...rest } = Object.fromEntries(await form(got[0]!)) as Record<string, string> & { file: any };
    expect(rest).toEqual({ model: "whisper-large-v3-turbo", language: "en", temperature: "0", response_format: "json", prompt: "Oak Hill Park, Priya" });
    expect([file.name, file.type, new Uint8Array(await file.arrayBuffer())]).toEqual(["speech.wav", "audio/wav", sound]);
  });
  it("keeps the hints short, and leaves them out when there are none", async () => {
    await p.listeners[0]!.hear(sound, "audio/wav", Array(100).fill("Riverside"), patient());
    await p.listeners[0]!.hear(sound, "audio/wav", [], patient());
    const sent = await Promise.all(got.map(form));
    expect(String(sent[0]!.get("prompt")).length).toBe(592); // 54 names of 9 letters and 53 commas with spaces
    expect(sent[1]!.has("prompt")).toBe(false);
  });
  it("can have a second host", async () => {
    const two = providersFrom({ ...ENV, LISTEN2_URL: `${here}/v1/`, LISTEN2_KEY: "k2", LISTEN2_MODEL: "whisper-1" }, local()).listeners;
    expect(two.map((l) => l.name)).toEqual(["Groq", "127.0.0.1"]);
    await two[1]!.hear(sound, "audio/wav", [], patient());
    expect([got[0]!.path, got[0]!.headers.authorization, (await form(got[0]!)).get("model")]).toEqual(["/v1/audio/transcriptions", "Bearer k2", "whisper-1"]);
  });
  it.each([400, 401, 429, 500])("fails out loud on %i, so the next host is tried", async (status) => {
    reply = () => ({ status, body: { error: { message: "gsk_hush is wrong" } } });
    await expect(p.listeners[0]!.hear(sound, "audio/wav", [], patient())).rejects.toThrow(new Error(`Groq ${status}`));
  });
  it("stops when it takes too long or is told to", async () => {
    reply = () => "silence";
    await expect(hurried.listeners[0]!.hear(sound, "audio/wav", [], patient())).rejects.toThrow(/timeout/i);
    await expect(p.listeners[0]!.hear(sound, "audio/wav", [], AbortSignal.timeout(30))).rejects.toThrow(/timeout/i);
  });
});

describe("the heartbeat", () => {
  it("is one request, and never a problem of ours", async () => {
    reply = () => ({ status: 500 });
    await p.heartbeat!();
    expect(got.map((r) => r.path)).toEqual(["/beat.test/abc"]);
    reply = () => "silence";
    await hurried.heartbeat!();
  });
});
