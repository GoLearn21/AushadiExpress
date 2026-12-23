/** What Rally keeps, and the two buttons that matter: take it all, or take it all away. */
import { Refused } from "../../api.js";
import type { App, Screen } from "../../app.js";
import { ask, button, choose, el, link, section, tell, toggle, words } from "../../ui.js";
import { filled, joined } from "./parts.js";
import type { Consent } from "./notifications.js";
import { turnOff } from "./push.js";

export const privacy: Screen = joined((root, at) => filled<{ consents: Consent[] }>(root, at, { title: "Privacy and your data", back: "/me" }, "/v1/consent", ({ consents }) => {
  const { app } = at, find = (kind: string) => consents.find((c) => c.kind === kind)!, terms = find("terms"), listening = find("hosted_listening"), bank = find("phrase_bank");
  const agree = (c: Consent, agreed: boolean) => app.api.post("/v1/consent", { kind: c.kind, version: c.version, agreed });
  return [
    ...(terms.ask ? [agreeCard(terms, agree)] : []),
    el("article", "card", el("h2", "", "What I keep"), el("ul", "plainly",
      el("li", "", "Your first name, email, photo and phone number if you gave them, and your home court."),
      el("li", "", "When you're free, and how you play."),
      el("li", "", "Your matches: who, when, where, the score, and whether you showed up."),
      el("li", "", "The messages I sent you, and what you agreed to.")),
      el("p", "note", "Other players see your first name, how you compare with them, how many matches you've played, and your photo when there's a match between you. Never your email, your week or a match you missed.")),
    section("When you talk to me", listeningChoice(listening, agree),
      toggle("Help me learn how people talk", bank.agreed === true, (on) => agree(bank, on), `${bank.words} Nothing is recorded yet, so for now I only remember your answer.`)),
    section("Take it with you", el("p", "", "One file with everything I hold about you."), button("Download my data", () => download(app))),
    section("Leave", el("p", "", "Deletes your account for good, right away."), button("Delete my account", () => leave(at.app), { kind: "danger" })),
    el("p", "small", link("/privacy?from=me", "Privacy policy"), link("/terms?from=me", "Terms")),
  ];
}));

function agreeCard(terms: Consent, agree: (c: Consent, on: boolean) => Promise<unknown>): HTMLElement {
  const card = el("article", "card", el("h2", "", "Our terms"), el("p", "", terms.words), el("div", "choices", button("I agree", async () => { await agree(terms, true); card.remove(); tell("Thanks."); document.querySelector("h1")?.focus(); }, { kind: "main" }), link("/terms?from=me", "Read them", "quiet")));
  return card;
}

function listeningChoice(c: Consent, agree: (c: Consent, on: boolean) => Promise<unknown>): HTMLElement {
  const box = el("div", "stack");
  // An answer to older words is no answer to these.
  let picked: "online" | "phone" | null = c.agreed === null || (c.agreed && c.ask) ? null : c.agreed ? "online" : "phone";
  const draw = () => box.replaceChildren(choose("Where your words are worked out", "listening", [
    { value: "online", label: "Online", more: c.words }, { value: "phone", label: "On this phone", more: "The sound never leaves your phone. The first time needs a 50 MB download." }], picked, async (v) => {
    try { await agree(c, v === "online"); picked = v; tell("Saved."); }
    catch (e) { draw(); box.querySelector<HTMLElement>("input")?.focus(); tell(v === "online" && e instanceof Refused && e.code === "unavailable" ? "Online listening isn't available right now. Your phone can do it." : words(e)); }
  }), ...(picked === null ? [el("p", "hint", "Not chosen yet. I'll ask the first time you talk.")] : []));
  draw();
  return box;
}

async function download(app: App): Promise<void> {
  const all = await app.api.get<object>("/v1/me/export"), a = el("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" })); a.download = "my-rally-data.json";
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  tell("Here it is. Look in your downloads.");
}

async function leave(app: App): Promise<void> {
  const line = (title: string, text: string) => el("p", "", el("strong", "", `${title} `), text);
  if (!(await ask({ title: "Delete your account?", danger: true, yes: "Delete it", no: "Keep my account", body: [
    line("Goes now:", "your name, email, phone number, photo, the times you're free, messages and settings. Any match coming up is called off, and the other player is told."),
    line("Stays:", "the matches you played, under \"Former player\", because half of each one is someone else's record. Reports stay too, so people are kept safe."),
    el("p", "", "This can't be undone."),
  ] }))) return;
  await app.outbox.flush();
  await app.api.post("/v1/me/delete", { sure: true });
  // A score still here has nobody left to belong to, and it names the other player.
  for (const e of await app.outbox.list()) await app.outbox.drop(e.n);
  await turnOff().catch(() => {});
  await app.signOut();
  app.go("/welcome", { replace: true });
  tell("Your account is deleted. Thanks for playing.");
}
