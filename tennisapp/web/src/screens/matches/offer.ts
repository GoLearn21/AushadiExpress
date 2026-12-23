/** One person, one time, one Court. Never a list to compare. */
import type { Opponent, When } from "@rally/domain/wire";
import type { Screen } from "../../app.js";
import { Refused } from "../../api.js";
import { button, el, link, page, tell, toggle, words } from "../../ui.js";
import { waiting } from "../account/parts.js";
import { alone, chips, choice, face, map, mark } from "./parts.js";

/** What GET /v1/offer answers. */
export type OfferAnswer = { waiting: number; offer: {
  id: string; again: boolean; say: string | null; person: Opponent; when: When; minutes: number; court: { name: string; meetAt: string };
  minutesAway: number; reasons: string[]; until: string | null; declineReasons: Array<{ id: string; label: string }>;
} | null };

export const offer: Screen = async (root, { app, signal, go }) => {
  const town = await app.me();
  page(root, { title: "Someone to play" }, waiting());
  await show();

  async function show() {
    const { offer: o, waiting: more } = await app.api.get<OfferAnswer>("/v1/offer", signal);
    if (!o) return void page(root, { title: "Nobody to show you yet" },
      el("p", "lead", "I look every morning, and again when something changes. You don't need to wait here."),
      link("/times", "Add more times", "main wide"), link("/", "Talk to Rally", "quiet wide"));
    if (!o.again) app.api.post(`/v1/offer/${o.id}/seen`).catch(() => {});
    const { person: p } = o;
    let hit = false;

    const answer = async (act: () => Promise<unknown>) => {
      try { await act(); }
      // Someone was quicker, or it lapsed. Say so calmly and show what there is now.
      catch (e) { if (e instanceof Refused && ["offer_gone", "already_done", "not_found", "time_gone"].includes(e.code)) { tell(words(e)); await show(); return; } throw e; }
    };
    const yes = () => answer(async () => {
      const { matchId } = await app.api.post<{ matchId: string }>(`/v1/offer/${o.id}/accept`, { kind: hit ? "hit" : "match" });
      go(`/match/${matchId}`, { replace: true });
    });
    const no = async () => {
      const why = await choice<{ reason: string | null }>("Not this one?", (pick) => [
        el("p", "hint", `Saying no is free, and ${p.firstName} won't know. A reason helps me find someone better.`),
        chips(...o.declineReasons.map((r) => button(r.label, () => pick({ reason: r.id })))), button("Skip, no reason", () => pick({ reason: null }), { kind: "main" })], "Go back");
      if (why) await answer(async () => { await app.api.post(`/v1/offer/${o.id}/decline`, why); tell("Okay, no problem."); await show(); });
    };
    page(root, { title: o.again ? "Still interested?" : "Someone to play", ...(o.say && { lead: o.say }) },
      el("article", "card poster",
        el("div", "who", face(app, p), el("h2", "", p.firstName), mark(p)), el("p", "level", p.level),
        el("p", "when", alone(o.when.words)), el("p", "where", map(o.court.name, typeof town === "object" && town ? town.market.name : "")), el("p", "where", `About ${o.minutesAway} minutes away`),
        ...(o.reasons.length ? [el("ul", "reasons", ...o.reasons.map((r) => el("li", "", r)))] : []),
        toggle("Just a hit", false, async (on) => { hit = on; }, "No score, and nobody's level changes."),
        el("div", "choices", button(`Ask ${p.firstName}`, yes, { kind: "main" }), button("Not this one", no))),
      ...(o.until ? [el("p", "hint", `I'll hold this ${o.until}.`)] : []),
      ...(more ? [el("p", "hint", `${more} more waiting after this one.`)] : []));
    scrollTo(0, 0);
  }
};
