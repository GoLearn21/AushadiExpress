import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The browser's side of a service worker: what it was asked to show and open. */
function worker(open: string[] = []) {
  const on: Record<string, (e: object) => void> = {}, shown: Array<{ title: string; body: string; data: { link: string } }> = [], windows = [...open], focused: string[] = [];
  const self = {
    location: { origin: "https://rally.test" }, addEventListener: (type: string, f: (e: object) => void) => { on[type] = f; },
    registration: { showNotification: async (title: string, o: { body: string; data: { link: string } }) => { shown.push({ title, body: o.body, data: o.data }); } },
    clients: {
      matchAll: async () => windows.map((_, i) => ({ focus: async () => { focused.push(windows[i]!); }, navigate: async (to: string) => { windows[i] = to; } })),
      openWindow: async (to: string) => { windows.push(to); },
    },
  };
  new Function("self", readFileSync(new URL("../public/push.js", import.meta.url), "utf8"))(self);
  const send = async (type: string, e: object) => { let done: Promise<unknown> | undefined; on[type]!({ ...e, waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; };
  return { shown, windows, focused, push: (text: string | null) => send("push", { data: text === null ? null : { json: () => JSON.parse(text) } }), tap: (link: string) => send("notificationclick", { notification: { data: { link }, close: () => { shown.length = 0; } } }) };
}

it("shows what the server sent", async () => {
  const w = worker();
  await w.push(JSON.stringify({ title: "Maya wants to play", body: "Saturday, 10 am, Oak Hill. Can you make it?", link: "/match/01J" }));
  expect(w.shown).toEqual([{ title: "Maya wants to play", body: "Saturday, 10 am, Oak Hill. Can you make it?", data: { link: "/match/01J" } }]);
});
it("still shows something when a push is empty or unreadable", async () => {
  for (const text of [null, "not json"]) { const w = worker(); await w.push(text); expect(w.shown).toEqual([{ title: "Something new on Rally", body: "Tap to see it.", data: { link: "/messages" } }]); }
});
it("a tap opens what it is about, in Rally if it is already open", async () => {
  const shut = worker(), there = worker(["https://rally.test/me"]);
  await shut.tap("/match/01J"); await there.tap("/match/01J");
  expect([shut.windows, there.windows, there.focused.length]).toEqual([["https://rally.test/match/01J"], ["https://rally.test/match/01J"], 1]);
});
it("never leaves Rally", async () => {
  const w = worker();
  await w.tap("https://elsewhere.test/x");
  expect(w.windows).toEqual(["https://rally.test/"]);
});
