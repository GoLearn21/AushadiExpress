/** The way in: what Rally is and where, then a sign-in, then the questions. */
import type { App, Route, Screen } from "../../app.js";
import { Refused } from "../../api.js";
import { button, el, field, link, page, section, tell, words } from "../../ui.js";
import { firstTimes, invited, joining, type Invite, type Places } from "./join.js";
import { atRest, form, remembered } from "./parts.js";

const HOUR = 3_600_000;
/** Reading the email can cost the page: a phone may throw it away meanwhile. */
const sent = remembered<{ email: string; at: number }>("code-sent");

const welcome: Screen = async (root, { app, query, signal, go }) => {
  const who = await app.me(), q = query.get("q");
  if (who === "new") return joining(root, q, { app, go, signal });
  if (who) return q === "times" ? firstTimes(root, { app, go, signal }) : go("/", { replace: true });
  const code = sent.get();
  if (code && Date.now() - code.at < HOUR) checkEmail(root, app, signal, code.email); else front(root, app, signal, code?.email ?? "");
};

function front(root: HTMLElement, app: App, signal: AbortSignal, was: string): void {
  const from = invited.get(), towns = el("div", "", el("p", "hint", "Looking up where we are."));
  const email = el("input"); email.type = "email"; email.autocomplete = "email"; email.inputMode = "email"; email.value = was; email.enterKeyHint = "send"; email.spellcheck = false;
  const providers = (["apple", "google"] as const).filter((p) => app.providers.includes(p)).map((p, i) => button(`Continue with ${p === "apple" ? "Apple" : "Google"}`, () => app.session.with(p), { kind: i ? "quiet" : "main" }));
  const main = page(root, { title: from ? `${from.firstName} wants to play tennis with you` : "Tennis with someone nearby, at your level", back: null, lead: "Say when you're free. Rally finds the player, the time and the court." },
    section("Where we are", towns),
    section("Come in", ...(providers.length ? [el("div", "stack", ...providers), el("p", "hint", "Or use your email.")] : []), form(button("Email me a code", () => {}, { kind: providers.length ? "quiet" : "main", type: "submit" }), async () => {
      const to = email.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(to)) throw new Error("Check that email address.");
      await app.session.sendCode(to);
      sent.set({ email: to, at: Date.now() }); checkEmail(root, app, signal, to);
    }, field("Your email", email, "No password. I'll send you a code."))),
    el("p", "small", link("/demo", "Try the demo first"), link("/terms", "Terms"), link("/privacy", "Privacy")));
  main.prepend(atRest()); main.classList.add("front");
  void app.api.get<Places>("/v1/places", signal).then(({ markets }) => towns.replaceChildren(markets.length
    ? el("ul", "towns", ...markets.map((m) => el("li", "", el("strong", "", m.name), el("span", "", m.players ? `${m.players} players` : "New here. Come and be one of the first."))))
    : el("p", "", "Nowhere yet. The first town opens soon.")),
  (e) => { if (!signal.aborted) towns.replaceChildren(el("p", "", words(e))); });
}

function checkEmail(root: HTMLElement, app: App, signal: AbortSignal, email: string): void {
  const code = el("input", "code"); code.inputMode = "numeric"; code.autocomplete = "one-time-code"; code.maxLength = 6; code.enterKeyHint = "go";
  const f = form("Continue", async () => {
    if (!/^\d{6}$/.test(code.value.trim())) throw new Error("The code is six digits.");
    try { await app.session.checkCode(email, code.value.trim()); } catch (e) { code.value = ""; throw e; }
    sent.set(null);
    await app.me(true);
    if (!signal.aborted) app.go("/welcome", { replace: true });
  }, field("Six-digit code", code));
  // Phones fill the code in by themselves; nobody should have to press anything after that.
  code.oninput = () => { if (/^\d{6}$/.test(code.value)) f.requestSubmit(); };
  page(root, { title: "Check your email", back: null, lead: "" }, el("p", "lead", "I sent a six-digit code to ", el("strong", "", email), "."), f, el("div", "choices",
    button("Send a new code", async () => { await app.session.sendCode(email); sent.set({ email, at: Date.now() }); tell("Sent. It can take a minute."); }),
    button("Use a different email", () => { sent.set(null); front(root, app, signal, email); document.getElementById("f-your-email")?.focus(); })));
}

const invite: Screen = async (root, { app, params, signal }) => {
  const code = params.code!, who = await app.me();
  let from: Omit<Invite, "code"> | null = null;
  try { from = await app.api.get<Omit<Invite, "code">>(`/v1/invite/${encodeURIComponent(code)}`, signal); }
  catch (e) { if (!(e instanceof Refused)) throw e; }
  if (who && who !== "new") {
    page(root, { title: "You're already on Rally", back: null, ...(from && { lead: `${from.firstName} sent this link. It's for friends who haven't joined yet.` }) }, link("/", "Talk to Rally", "main"));
    return;
  }
  if (!from) { page(root, { title: "That invite doesn't work any more", back: null, lead: "It doesn't matter. You don't need one to join." }, link("/welcome", "Join Rally anyway", "main")); return; }
  invited.set({ code, ...from });
  page(root, { title: `${from.firstName} wants to play tennis with you`, back: null, lead: `${from.firstName} plays in ${from.market} with Rally. Say when you're free, and Rally finds the player, the time and the court.` },
    link("/welcome", `Join ${from.firstName}`, "main"), link("/demo", "See how it works first", "quiet")).prepend(atRest());
};

export const welcomeRoutes: Route[] = [{ path: "/welcome", title: "Welcome", show: welcome }, { path: "/i/:code", title: "You're invited", show: invite }];
