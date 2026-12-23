/** You: how your partner will know you, your level in words, and the way to everything else. */
import { BANDS, type Band } from "@rally/domain/rating";
import type { App, Me, Screen } from "../../app.js";
import { busy, button, el, field, link, page, tell } from "../../ui.js";
import { aFirstName, type Places } from "./join.js";
import { filled, form, joined } from "./parts.js";
import { cropped } from "./photo.js";
import { turnOff } from "./push.js";

const row = (href: string, text: string, small?: string) => el("li", "", (() => { const a = link(href, "", "go"); a.append(el("span", "", text, ...(small ? [el("small", "", small)] : []))); return a; })());

/** Every word here is the server's own number or a plain fact about where it came from. */
function levelCard({ band, level, matchesCounted: n }: Me): HTMLElement {
  const b = BANDS[band as Band];
  return el("article", "card", el("p", "level", "How you play"), el("h2", "", b.label),
    el("p", "", level.sure ? `About ${level.level.toFixed(1)} NTRP.` : `Somewhere from ${level.from.toFixed(1)} to ${level.to.toFixed(1)} NTRP.`),
    el("p", "note", n === 0 ? "That's from what you told me, set a little low so your first match is a kind one. Your matches will settle it." : `From ${n === 1 ? "one match" : `${n} matches`} you've played on Rally${level.sure ? "." : ". A few more and I'll be surer."}`),
    ...(n === 0 ? [el("div", "choices", link("/me/level", "That's not me", "quiet"))] : []));
}

export const me: Screen = joined(async (root, { app, go, signal, query }) => {
  // Fresh each time: a match may have moved their level since.
  const who = await app.me(true);
  if (who === null || who === "new" || signal.aborted) return;
  // A match that needs their photo first sends them here, and gets them back.
  const back = /^\/match\/[\w-]+$/.exec(query.get("back") ?? "")?.[0] ?? "/";
  const main = page(root, { title: who.firstName, back }, levelCard(who),
    el("ul", "rows", row("/times", "When you're free", who.availabilityStale ? "Have a look. It decides who I can find you." : undefined), row("/hold", "Who's around"), row("/me/details", "Name, home court and distance", `${who.home.name}, up to ${who.maxTravelMinutes} minutes away`)),
    el("ul", "rows", row("/messages", "Messages"), row("/me/notifications", "How I reach you"), row("/me/privacy", "Privacy and your data")),
    el("ul", "rows", row("/invite", "Invite a friend"), row("/help", "Help")),
    button("Sign out", async () => { await app.signOut(); await turnOff().catch(() => {}); go("/welcome", { replace: true }); }));
  const { face, photo } = portrait(app, who);
  main.prepend(face); main.querySelector("h1")!.after(photo); main.classList.add("me");
});

function portrait(app: App, who: Me): { face: HTMLElement; photo: HTMLElement } {
  const face = el("div", "portrait none"), file = el("input"), note = el("p", "hint");
  file.type = "file"; file.accept = "image/*"; file.hidden = true;
  const show = async (path: string | null) => {
    const src = path && await app.api.photo(path);
    if (!src) return;
    const img = el("img", "portrait"); img.src = src; img.alt = "Your photo"; img.width = img.height = 132; face.className = ""; face.removeAttribute("aria-hidden"); face.replaceChildren(img);
    choose.textContent = "Change photo"; note.textContent = "Players you're matched with see this, so they can find you at the court.";
  };
  const choose = button("Add a photo", () => file.click());
  note.textContent = "So your partner can find you at the court. You'll need one before your first match.";
  face.setAttribute("aria-hidden", "true"); face.textContent = who.firstName[0]!;
  file.onchange = () => {
    const f = file.files?.[0]; file.value = "";
    if (f) void busy(choose, async () => {
      const picture = await cropped(f);
      if (!picture) return;
      await app.api.upload("/v1/me/photo", picture, picture.type);
      const now = await app.me(true);
      if (now && now !== "new") await show(now.photo);
      tell("Saved. That's what your partner will see.");
    }).then(() => choose.focus());
  };
  void show(who.photo);
  return { face: el("div", "face-of", face), photo: el("div", "face-of", choose, file, note) };
}

const FAR = [10, 15, 20, 30, 45, 60];
export const details: Screen = joined((root, { app, go, signal }, was) => filled<Places>(root, { app, signal }, { title: "About you", back: "/me" }, "/v1/places", ({ markets }) => {
  const name = el("input"), court = el("select"), far = el("select");
  name.autocomplete = "given-name"; name.maxLength = 24; name.value = was.firstName;
  court.append(...(markets.find((m) => m.id === was.market.id)?.facilities ?? [was.home]).map((f) => new Option(f.name, f.id))); court.value = was.home.id;
  far.append(...[...new Set([...FAR, was.maxTravelMinutes])].sort((a, b) => a - b).map((n) => new Option(`${n} minutes`, String(n)))); far.value = String(was.maxTravelMinutes);
  return [form("Save", async () => {
    await app.api.post("/v1/me", { firstName: aFirstName(name), homeFacilityId: court.value, maxTravelMinutes: Number(far.value) });
    await app.me(true); tell("Saved."); go("/me", { replace: true });
  }, field("First name", name, "The only name other players see."), field("Home court", court), field("How far you'll travel", far, "Roughly, by car, from your home court."))];
}));
