/** Joining: one question a screen, each with its own address, so Back works and leaving loses nothing. */
import type { YearsAway } from "@rally/domain/rating";
import { Refused } from "../../api.js";
import type { App } from "../../app.js";
import type { Go } from "../../router.js";
import { choose, el, field, link, page } from "../../ui.js";
import { awayCards, levelCards, PICK_AWAY, PICK_LEVEL, type Level } from "./level.js";
import { form, remembered, tick, waiting } from "./parts.js";
import { timesPicker, type TimesView } from "./times.js";

export type Places = { markets: Array<{ id: string; name: string; players: string | null; facilities: Array<{ id: string; name: string; lights: boolean }> }> };
export type Invite = { code: string; firstName: string; market: string };
type Answers = { firstName?: string; marketId?: string; homeFacilityId?: string; level?: Level; yearsAway?: YearsAway };
const answers = remembered<Answers>("joining");
export const invited = remembered<Invite>("invited");

/** What they agree to, and which version of it. If the server's words move on, it will ask again. */
const TERMS = { version: 1, words: "I agree to Rally's terms and privacy policy." };
const STEPS = ["name", "court", "level", "away", "ready", "times"] as const;
type Step = (typeof STEPS)[number];
const unanswered = (a: Answers): Step => (!a.firstName ? "name" : !a.homeFacilityId ? "court" : !a.level ? "level" : !a.yearsAway ? "away" : "ready");
const at = (s: Step) => `/welcome?q=${s}`;

type Here = { app: App; go: Go; signal: AbortSignal };
export async function joining(root: HTMLElement, q: string | null, { app, go, signal }: Here): Promise<void> {
  const was = answers.get() ?? {}, furthest = unanswered(was), step = STEPS.find((s) => s === q);
  if (!step || STEPS.indexOf(step) > STEPS.indexOf(furthest)) return go(at(furthest), { replace: true });
  const set = (more: Partial<Answers>) => answers.set(Object.assign(was, more));
  const n = STEPS.indexOf(step), next = () => go(at(STEPS[n + 1]!)), o = { back: n ? at(STEPS[n - 1]!) : null };

  if (step === "name") {
    const input = el("input"); input.autocomplete = "given-name"; input.maxLength = 24; input.value = was.firstName ?? ""; input.autocapitalize = "words"; input.enterKeyHint = "next";
    question(root, n, { ...o, title: "What's your first name?", lead: "It's the only name other players see." }, form("Next", () => { set({ firstName: aFirstName(input) }); next(); }, field("First name", input)));
  } else if (step === "court") {
    question(root, n, { ...o, title: "Where do you like to play?", lead: "Pick your usual court. I'll look at the ones nearby too." }, waiting());
    const { markets } = await app.api.get<Places>("/v1/places", signal);
    let court = was.homeFacilityId ?? null, market = markets.find((m) => m.id === was.marketId) ?? markets.find((m) => m.name === invited.get()?.market) ?? markets[0];
    if (!market) throw new Error("Rally isn't open anywhere yet. Check back soon.");
    const courts = el("div"), show = () => courts.replaceChildren(choose(markets.length > 1 ? "Your court" : `Courts in ${market!.name}`, "court",
      market!.facilities.map((f) => ({ value: f.id, label: f.name, ...(f.lights && { more: "Has lights" }) })), court, (id) => { court = id; }));
    const town = el("select"); town.append(...markets.map((m) => new Option(m.name, m.id))); town.value = market.id;
    town.onchange = () => { market = markets.find((m) => m.id === town.value)!; court = null; show(); };
    show();
    question(root, n, { ...o, title: "Where do you like to play?", lead: "Pick your usual court. I'll look at the ones nearby too." }, form("Next", () => {
      if (!court) throw new Error("Pick the court you'd use most.");
      set({ marketId: market!.id, homeFacilityId: court }); next();
    }, ...(markets.length > 1 ? [field("Your town", town)] : []), courts));
  } else if (step === "level") {
    let level = was.level ?? null;
    question(root, n, { ...o, title: "How do you play?", lead: "Be kind to yourself. Your first few matches will settle it." }, form("Next", () => { if (!level) throw new Error(PICK_LEVEL); set({ level }); next(); }, levelCards(level, (l) => { level = l; })));
  } else if (step === "away") {
    let away = was.yearsAway ?? null;
    question(root, n, { ...o, title: "Have you been away from tennis?", lead: "If it's been a while, I'll find you an easier first match." }, form("Next", () => { if (!away) throw new Error(PICK_AWAY); set({ yearsAway: away }); next(); }, awayCards(away, (y) => { away = y; })));
  } else {
    const adult = tick("I'm 18 or over."), terms = tick(TERMS.words), read = (href: string, text: string) => link(`${href}?from=joining`, text);
    question(root, n, { ...o, title: `Nearly there, ${was.firstName}`, lead: "Two things to agree to, and you're in." }, form("Join Rally", async () => {
      if (!adult.box.checked) throw new Error("Rally is for people 18 and over. Tick the first box if that's you.");
      if (!terms.box.checked) throw new Error("Tick the second box to agree to the terms and privacy policy.");
      const { firstName, marketId, homeFacilityId, level, yearsAway } = was;
      await app.api.post("/v1/join", { firstName, marketId, homeFacilityId, ...level, yearsAway, adult: true, inviteCode: invited.get()?.code ?? null })
        // They pressed again after an answer that got lost.
        .catch((e) => { if (!(e instanceof Refused && e.code === "already_joined")) throw e; });
      await app.api.post("/v1/consent", { kind: "terms", version: TERMS.version, agreed: true });
      await app.me(true);
      go(at("times"), { replace: true });
      answers.set(null); invited.set(null);
    }, el("div", "ticks", adult.row, terms.row), el("p", "small", read("/terms", "Read the terms"), read("/privacy", "Read the privacy policy"))));
  }
}

/** The last question, once they have joined, because the count of players is theirs. */
export async function firstTimes(root: HTMLElement, { app, go, signal }: Here): Promise<void> {
  const o = { title: "When can you usually play?", back: null, lead: "Most people play weekend mornings, so I've picked those. Change anything." };
  question(root, 5, o, waiting());
  const picker = timesPicker(app, await app.api.get<TimesView>("/v1/times", signal));
  question(root, 5, o, form("Start", async () => { await picker.save(); go("/", { replace: true }); }, picker.box));
}

/** Letters only, like the server: a first name is not a message. */
export function aFirstName(input: HTMLInputElement): string {
  const name = input.value.trim();
  if (!/^\p{L}[\p{L}'’\- ]*$/u.test(name)) { input.setAttribute("aria-invalid", "true"); throw new Error("Just your first name, in letters."); }
  return name;
}
function question(root: HTMLElement, n: number, o: Parameters<typeof page>[1], body: HTMLElement): void {
  const bar = el("p", "steps", el("span", "", `${n + 1} of ${STEPS.length}`), ...STEPS.map((_, i) => { const s = el("i", i <= n ? "done" : ""); s.setAttribute("aria-hidden", "true"); return s; }));
  page(root, o, body).prepend(bar);
}
