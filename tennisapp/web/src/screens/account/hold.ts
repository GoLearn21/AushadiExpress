/** Between saying when you're free and the first Offer: what is really happening, and when the next look is. */
import { upper } from "@rally/domain/voice/speech";
import type { When } from "@rally/domain/wire";
import type { Screen } from "../../app.js";
import { inviteCard } from "../../talk/cards.js";
import { el, link, page, section } from "../../ui.js";
import { filled, joined } from "./parts.js";
import { thisPhone } from "./push.js";
import { crowd, type People, type TimesView } from "./times.js";

type Hold = { looked: When | null; next: When; people: People | null; invite: boolean; nearFits: Array<{ level: string; when: string; minutes: number }> };

export const hold: Screen = joined(async (root, { app, signal }, me) => {
  if (me.paused) return filled<Hold>(root, { app, signal }, { title: "Your matching is paused", back: "/me" }, "/v1/hold", () => [
    el("p", "lead", "I'm not looking for a match for you until we've talked. We'll be in touch."), link("/help?from=hold", "Tell us something", "main")]);
  // Nobody is looked for until they have said when they can play.
  if (me.availabilityStale && !(await app.api.get<TimesView>("/v1/times", signal)).saved) {
    page(root, { title: "First, when are you free?", back: "/", lead: "Then I can start looking. It takes a few taps." }, link("/times", "Pick my times", "main"));
    return;
  }
  const nudge = el("div");
  await filled<Hold>(root, { app, signal }, { title: "I'm looking for your match", back: "/" }, "/v1/hold", ({ looked, next, people, invite, nearFits }) => [
    el("article", "card", el("p", "level", "Next look"), el("p", "when", upper(next.words)),
      el("p", "note", looked ? `I last looked ${looked.words}. You'll hear from me when somebody fits.` : "That will be my first look for you. You'll hear from me when somebody fits.")),
    ...(people && !invite ? [crowd(people)] : []),
    ...(nearFits.length ? [section("People who nearly fit", el("p", "hint", "Real players, no names. You'll see who it is when I have a match to offer you."),
      el("ul", "near", ...nearFits.map((n) => el("li", "", el("strong", "", n.when), el("span", "", n.level), el("span", "", `About ${n.minutes} minutes away`)))))] : []),
    ...(invite ? [section("Know someone who plays?", el("p", "", "It's early days here. One more player makes a match much more likely, for both of you."), inviteCard(async () => location.origin + (await app.api.post<{ path: string }>("/v1/invite")).path))]
      : looked && !nearFits.length ? [el("p", "empty", "Nobody close enough yet. One more time in your week usually changes that.")] : []),
    el("div", "stack", link("/times", me.availabilityStale ? "Check when you're free" : "Change when you're free", "quiet"), nudge),
  ]);
  await app.api.post("/v1/hold/seen", {}, { signal }).catch(() => {});
  // The moment a message is worth having is while they wait for one.
  if ((await thisPhone(app).catch(() => null))?.state === "off") nudge.replaceChildren(link("/me/notifications", "Tell me the moment someone fits", "quiet wide"));
});
