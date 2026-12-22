/** The front door: the conversation, with the two places tapping can take you. */
import type { MatchList } from "@rally/domain/wire";
import type { App, Screen } from "../app.js";
import { startTalk } from "../talk/app.js";
import { ears } from "../talk/ears.js";
import { deviceVoice } from "../talk/mouth.js";
import { serverTalk } from "../talk/talk.js";
import { ask, el } from "../ui.js";

type Consent = { kind: string; version: number; words: string; agreed: boolean | null; ask: boolean };
const ICONS = {
  matches: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 2.8V7M16 2.8V7"/></svg>',
  me: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4 21c.6-4.4 3.8-6.6 8-6.6s7.400 2.200 8 6.600"/></svg>',
};
function icon(href: string, name: string, svg: string) {
  const a = el("a"); a.href = href; a.setAttribute("aria-label", name); a.innerHTML = svg; // a constant, above
  return a;
}

/** Whether speech may leave the phone. Asked once, in words the server keeps, the first time they tap to talk. */
async function hearing(app: App) {
  let hosted = false;
  const find = async () => (await app.api.get<{ consents: Consent[] }>("/v1/consent")).consents.find((c) => c.kind === "hosted_listening");
  const known = find().then((c) => { hosted = c?.agreed === true && !c.ask; return c; }).catch(() => undefined);
  return {
    hosted: () => hosted,
    async before() {
      const c = await known;
      if (!c?.ask) return;
      const agreed = await ask({ title: "How should I listen?", body: [el("p", "", c.words), el("p", "hint", "Or your phone can listen by itself. That needs a 50 MB download first.")], yes: "Use online listening", no: "On this phone" });
      hosted = agreed;
      await app.api.post("/v1/consent", { kind: c.kind, version: c.version, agreed }).catch(() => { hosted = false; });
    },
  };
}

export const home: Screen = async (root, { app, signal, go }) => {
  const who = await app.me();
  if (who === null || who === "new") return go("/welcome", { replace: true });
  const listening = await hearing(app), matches = icon("/matches", "Matches", ICONS.matches);
  void app.api.get<MatchList>("/v1/matches", signal).then(({ waitingOnMe }) => {
    if (!waitingOnMe.length) return;
    matches.dataset.n = String(waitingOnMe.length); matches.setAttribute("aria-label", `Matches, ${waitingOnMe.length} waiting for you`);
  }).catch(() => {});
  const down = startTalk(root, {
    ears: ears({ hosted: listening.hosted, hear: async (wav, stop) => (await app.api.upload<{ words: string | null }>("/v1/talk/listen", wav, "audio/wav", stop)).words }),
    mouth: deviceVoice(), talk: serverTalk(app.api), before: listening.before, photo: (path) => app.api.photo(path),
    inviteLink: async () => location.origin + (await app.api.post<{ path: string }>("/v1/invite")).path,
    menu: [el("nav", "menu", matches, icon("/me", "You", ICONS.me))],
  });
  return down;
};
