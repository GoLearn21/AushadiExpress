/** The conversation, on the real server: finding someone, answering, two tabs, driving, and no server at all. */
import type { Page } from "@playwright/test";
import { expect, test, type Member, type Stack } from "./help.js";
import { heading, pair, signal, tap } from "./town.js";

const EVERY_DAY = [...["mon", "tue", "wed", "thu", "fri"].map((d) => `${d}_evening`), ...["sat", "sun"].flatMap((d) => [`${d}_morning`, `${d}_afternoon`])];
/** Two neighbours free some of every day, and the first one's phone open at the front door. */
async function neighbours(rally: Stack) {
  const t = await pair(rally);
  for (const p of [t.a, t.b]) await p.post("/v1/times", { on: EVERY_DAY, flexible: false, drop: [] });
  await t.a.page.goto("/");
  return t;
}
async function type(p: Page, words: string) {
  await p.getByLabel("Type instead of talking").fill(words);
  await p.getByRole("button", { name: "Send", exact: true }).click();
}
const said = (p: Page) => p.locator(".said");
const card = (p: Page) => p.getByRole("region", { name: "Details" });
const asks = (rally: Stack, a: Member) => rally.sql("select state, source from match where a_id = $1", a.id);

test("typed: find someone, ask, and they say yes on their own phone", async ({ rally }) => {
  const { a, b } = await neighbours(rally);
  await type(a.page, "find me a match tomorrow");
  await expect(card(a.page).getByRole("heading", { name: "Maya" })).toBeVisible();
  await expect(card(a.page).getByText(/^Tomorrow, \d/)).toBeVisible();
  await expect(card(a.page).getByRole("button")).toHaveText(["Ask Maya", "Someone else"]);
  expect(await asks(rally, a)).toEqual([]);
  await type(a.page, "yes");
  await expect(said(a.page)).toContainText("Asked");
  expect(await asks(rally, a)).toEqual([{ state: "asked", source: "talk" }]);

  await b.page.goto("/");
  await expect(b.page.getByRole("link", { name: "Matches, 1 waiting for you" })).toBeVisible();
  // The very first hello is only a hello. After it, whoever is waiting comes first.
  await type(b.page, "start over");
  await expect(card(b.page).getByRole("heading", { name: "Ada" })).toBeVisible();
  await type(b.page, "yes");
  await expect(said(b.page)).toContainText("You're on with Ada");
  expect(await asks(rally, a)).toEqual([{ state: "scheduled", source: "talk" }]);
  // The same match, the same words, where tapping leads.
  await b.page.getByRole("link", { name: "Matches" }).click();
  await b.page.getByRole("link", { name: /You're on with Ada/ }).click();
  await expect(heading(b.page, "You're on with Ada")).toBeVisible();
});

test("tapped: the buttons do what the words do", async ({ rally }) => {
  const { a, b } = await neighbours(rally);
  await a.page.getByRole("button", { name: "Find me a match" }).click();
  await tap(a.page, "Ask Maya");
  await expect(said(a.page)).toContainText("Asked");
  expect(await asks(rally, a)).toEqual([{ state: "asked", source: "talk" }]);
  await b.page.goto("/");
  await type(b.page, "start over");
  await tap(b.page, "Can't make it");
  await expect(card(b.page).getByRole("heading", { name: "Ada" })).toBeHidden();
  expect(await asks(rally, a)).toEqual([{ state: "declined", source: "talk" }]);
});

test("a yes to a screen that is out of date does nothing, and shows what is being asked now", async ({ rally }) => {
  const { a } = await neighbours(rally), old = a.page, now = await old.context().newPage();
  await type(old, "find me a match tomorrow");
  await expect(card(old).getByRole("heading", { name: "Maya" })).toBeVisible();
  await now.goto("/");
  await type(now, "find me a match");
  await type(now, "how good are they");
  const question = await said(now).textContent();
  await tap(old, "Ask Maya");
  await expect(said(old)).toHaveText(question!);
  expect(await asks(rally, a)).toEqual([]);
  // And from there it works.
  await tap(old, "Ask Maya");
  await expect(said(old)).toContainText("Asked");
});

test("with no server it says so, does nothing, and keeps what was typed", async ({ rally }) => {
  const { a } = await neighbours(rally), p = a.page;
  await expect(said(p)).toContainText("When do you want to play?");
  await signal(p, "none");
  await type(p, "find me a match tomorrow");
  await expect(said(p)).toHaveText(/couldn't reach|can't reach/i);
  await expect(p.getByLabel("Type instead of talking")).toHaveValue("find me a match tomorrow");
  await signal(p, "ok");
  await p.getByRole("button", { name: "Send", exact: true }).click();
  await expect(card(p).getByRole("heading", { name: "Maya" })).toBeVisible();
});

/** A microphone the test can speak into, and a voice that finishes quickly. The phone's own parts, not ours. */
const phoneParts = () => {
  let ears: AudioContext | undefined, loud: GainNode;
  navigator.mediaDevices.getUserMedia = async () => {
    if (!ears) { ears = new AudioContext(); const tone = ears.createOscillator(); loud = ears.createGain(); loud.gain.value = 0; tone.connect(loud); tone.start(); }
    const out = ears.createMediaStreamDestination(); loud.connect(out); return out.stream;
  };
  Object.assign(window, { speak: () => { loud.gain.value = 0.5; setTimeout(() => { loud.gain.value = 0; }, 700); } });
  const voice = { getVoices: () => [{ name: "Test", lang: "en-US" }], speak: (u: SpeechSynthesisUtterance) => setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 50), cancel() {}, addEventListener() {} };
  Object.defineProperty(window, "speechSynthesis", { value: voice });
};
test("driving, a yes is only saved, and is asked again once parked", async ({ rally }) => {
  const { a } = await neighbours(rally), p = a.page;
  const { consents } = await a.get<{ consents: Array<{ kind: string; version: number }> }>("/v1/consent"), c = consents.find((x) => x.kind === "hosted_listening")!;
  await a.post("/v1/consent", { kind: c.kind, version: c.version, agreed: true });
  await p.addInitScript(phoneParts);
  await p.goto("/");
  const say = async (words: string) => {
    await expect(p.getByText("Listening", { exact: true })).toBeVisible();
    await rally.control("heard", { words });
    await p.evaluate(() => (window as unknown as { speak(): void }).speak());
    await expect(p.locator(".heard")).toHaveText(`“${words}”`);
  };
  await tap(p, "I'm driving");
  await say("find me a match tomorrow");
  await expect(said(p)).toContainText("Maya");
  // At the wheel there is nothing to read and nothing to press but the one big button.
  await expect(card(p).getByRole("button")).toHaveCount(0);
  await say("yes");
  await expect(said(p)).toContainText(/parked/i);
  await say("save it for when I'm parked");
  expect(await asks(rally, a)).toEqual([]);
  expect(await rally.sql("select 1 from saved_item where player_id = $1", a.id)).toHaveLength(1);
  await tap(p, "I'm parked");
  await tap(p, "Ask Maya");
  await expect(said(p)).toContainText("Asked");
  expect(await asks(rally, a)).toEqual([{ state: "asked", source: "talk" }]);
});
