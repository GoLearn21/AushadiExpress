/** How someone plays, in words. Asked when joining, and again if they think better of it. */
import { BANDS, YEARS_AWAY, type Band, type YearsAway } from "@rally/domain/rating";
import type { Screen } from "../../app.js";
import { choose, el, field, page, tell } from "../../ui.js";
import { form, joined } from "./parts.js";

export type Level = { band: Band | null; declaredLevel: number | null };
const NTRP = ["2.0", "2.5", "3.0", "3.5", "4.0", "4.5", "5.0", "5.5"];

/** `pick` hears every change, with null while there is nothing to send yet. */
export function levelCards(was: Level | null, pick: (l: Level | null) => void): HTMLElement {
  const number = el("select"); number.id = "ntrp";
  number.append(new Option("Pick one", ""), ...NTRP.map((n) => new Option(n, n)));
  if (was?.declaredLevel) number.value = was.declaredLevel.toFixed(1);
  const typed = field("Your NTRP", number, "Only know your UTR? The two don't line up exactly, so pick the NTRP you'd play at.");
  typed.hidden = !was?.declaredLevel;
  const say = () => pick(number.value ? { band: null, declaredLevel: Number(number.value) } : null);
  number.onchange = say;
  const cards = choose<Band | "number">("The one that sounds most like you today", "band", [
    ...(Object.keys(BANDS) as Band[]).map((b) => ({ value: b, label: BANDS[b].label, more: BANDS[b].blurb })), { value: "number", label: "I know my NTRP or UTR" },
  ], was?.declaredLevel ? "number" : was?.band ?? null, (v) => {
    typed.hidden = v !== "number";
    if (v === "number") say(); else pick({ band: v, declaredLevel: null });
  });
  return el("div", "stack", cards, typed);
}
export const awayCards = (was: YearsAway | null, pick: (y: YearsAway) => void) =>
  choose("Time away", "away", (Object.keys(YEARS_AWAY) as YearsAway[]).map((y) => ({ value: y, label: YEARS_AWAY[y] })), was, pick);
export const PICK_LEVEL = "Pick the one that sounds most like you.", PICK_AWAY = "Pick how long it's been.";

export const changeLevel: Screen = joined((root, { app, go }, me) => {
  if (me.matchesCounted) return go("/me", { replace: true });
  let level: Level | null = { band: me.band as Band, declaredLevel: null }, away: YearsAway | null = null;
  page(root, { title: "How do you play?", back: "/me", lead: "It decides who you meet first. Other players only see how you compare with them." },
    form("Save", async () => {
      if (!level) throw new Error(PICK_LEVEL);
      if (!away) throw new Error(PICK_AWAY);
      await app.api.post("/v1/me/level", { ...level, yearsAway: away });
      await app.me(true); tell("Saved."); go("/me", { replace: true });
    }, levelCards(level, (l) => { level = l; }), awayCards(null, (y) => { away = y; })));
});
