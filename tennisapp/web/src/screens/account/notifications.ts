/** How Rally reaches someone: this phone, and texts if they want them. Both are off until they say so. */
import { Refused } from "../../api.js";
import type { App, Me, Screen } from "../../app.js";
import { button, el, field, page, section, tell, words } from "../../ui.js";
import { form, joined, tick, waiting } from "./parts.js";
import { thisPhone, turnOff, turnOn, type PushState } from "./push.js";

export type Consent = { kind: string; version: number; words: string; agreed: boolean | null; ask: boolean };

export const notifications: Screen = joined(async (root, { app, signal }, me) => {
  const phone = el("div", "", waiting()), texts = el("div");
  page(root, { title: "How I reach you", back: "/me", lead: "When someone asks you to play, says yes, or changes something. Never news or ads." }, phone, texts);
  const draw = async () => {
    const { state, key } = await thisPhone(app);
    if (signal.aborted) return;
    const show = (s: PushState, focus = false) => { phone.replaceChildren(pushCard(app, s, key, (next) => show(next, true))); if (focus) phone.querySelector<HTMLElement>("h2")?.focus(); };
    show(state);
  };
  void draw().catch((e) => { if (!signal.aborted) phone.replaceChildren(el("article", "card", el("h2", "", "Messages on this phone"), el("p", "", words(e)), el("div", "choices", button("Try again", draw)))); });

  const { consents } = await app.api.get<{ consents: Consent[] }>("/v1/consent", signal);
  const showTexts = (now: Me, focus = false) => { texts.replaceChildren(textsPart(app, now, consents.find((c) => c.kind === "sms")!, (next) => showTexts(next, true))); if (focus) texts.querySelector<HTMLElement>("h2")?.focus(); };
  showTexts(me);
});

function pushCard(app: App, state: PushState, key: string | null, next: (s: PushState) => void): HTMLElement {
  const card = (title: string, ...body: Array<Node | string>) => { const h = el("h2", "", title); h.tabIndex = -1; return el("article", "card", h, ...body); };
  const line = (text: string) => el("p", "", text), steps = (...all: string[]) => el("ol", "how", ...all.map((s) => el("li", "", s)));
  switch (state) {
    case "on": return card("On for this phone", line("You'll hear the moment something needs you, and nothing at night that can wait."), el("div", "choices", button("Turn off", async () => { await turnOff(); next("off"); })));
    case "off": return card("Hear it first", line("Good times go to whoever answers first. Rally can tell you on this phone, even when it's closed."), line("Your browser will ask if that's okay."),
      el("div", "choices", button("Turn on", async () => { const s = await turnOn(app, key!); if (s === "off") tell("Nothing changed. You can turn it on any time."); next(s); }, { kind: "main" })));
    case "refused": return card("Blocked on this phone", line("Your browser was told not to let Rally send you anything. Only you can change that:"),
      steps("Open your browser's settings for this site, or your phone's settings for Rally.", "Find Notifications and choose Allow.", "Come back here."), el("div", "choices", button("I've done that", async () => next((await thisPhone(app)).state))));
    case "add_to_home": return card("Put Rally on your home screen", line("On an iPhone or iPad, only apps on the home screen can tell you things."),
      steps("Tap the Share button in Safari.", "Choose Add to Home Screen, then Add.", "Open Rally from its new icon, sign in, and come back here."));
    case "unsupported": return card("This browser can't do it", line("It has no way to show you messages. Try your phone's own browser, or turn on texts below. Until then I'll email you."));
    case "not_yet": return card("Not ready yet", line("Rally can't send messages to phones yet. Until then I'll email you, and everything is under Messages too."));
  }
}

const pretty = (e164: string) => e164.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
function textsPart(app: App, me: Me, sms: Consent, next: (me: Me) => void): HTMLElement {
  const input = el("input"); input.type = "tel"; input.inputMode = "tel"; input.autocomplete = "tel"; input.value = me.phone ? pretty(me.phone) : "";
  const ok = tick(sms.words, me.smsOk);
  ok.row.classList.add("fine");
  const save = async (phone: string | null, smsOk: boolean) => {
    await app.api.post("/v1/me/phone", { phone, smsOk, version: sms.version });
    const now = await app.me(true);
    tell(phone ? smsOk ? "Saved. Texts are on." : "Saved. Texts are off." : "Your number is gone.");
    if (now && now !== "new") next(now);
  };
  const bad = () => { input.setAttribute("aria-invalid", "true"); return new Error("Check that number. It should be a US one, like (212) 555-0123."); };
  const part = section("Your phone number", el("p", "", "The person you're playing sees it only after you've both confirmed, so you can find each other. Nobody else ever does."), form("Save", async () => {
    const digits = input.value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (!digits && !ok.box.checked && me.phone) return save(null, false);
    if (digits.length !== 10) throw bad();
    await save(`+1${digits}`, ok.box.checked).catch((e) => { throw e instanceof Refused && e.code === "bad_input" ? bad() : e; });
  }, field("Mobile number", input), el("div", "ticks", ok.row)), ...(me.phone ? [button("Remove my number", () => save(null, false))] : []));
  part.querySelector("h2")!.tabIndex = -1;
  return part;
}
