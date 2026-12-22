/**
 * The Talk screen. One turn at a time: Rally speaks, then listens, then speaks.
 * What to say and do is decided by the domain's `respond`; this file only runs the turn.
 * Tapping a button and typing go through the same path as speech.
 */
import { expecting, greet, respond, FRESH, type Card, type Effect, type Memory } from "@rally/domain/voice/brain";
import { ball, type Mood } from "./ball.js";
import { draftCard, el, render } from "./cards.js";
import type { Draft, World } from "./demo.js";
import { DONE, type Ears } from "./ears.js";
import type { Mouth } from "./mouth.js";

const LABEL: Record<Mood, string> = { idle: "Tap to talk", listening: "Listening", thinking: "One second", speaking: "Tap to interrupt" };
const STARTERS: Array<[string, string]> = [["Find me a match", "find me a match"], ["What's next?", "what's my next match"], ["My record", "how am I doing"], ["Invite a friend", "invite a friend"]];

export function startTalk(root: HTMLElement, { ears, mouth, world, note }: { ears: Ears | null; mouth: Mouth; world: World; note: string }) {
  const opening = greet(world.facts());
  let memory: Memory = opening.memory;
  let card: Card = opening.card;
  let live = false;              // the hands-free conversation is on
  let turn = new AbortController();
  let mood: Mood = "idle";
  let inviting = false;
  let canHear = ears !== null;

  const drive = el("button", "drive", "I'm driving"); drive.type = "button";
  const orb = el("button", "ball"); orb.type = "button";
  const visual = ball(orb);
  const label = el("p", "label"); label.id = "talk-label"; orb.setAttribute("aria-describedby", "talk-label");
  const said = el("p", "said", opening.say); said.setAttribute("aria-live", "polite");
  const heard = el("p", "heard");
  const slot = el("section", "slot"); slot.setAttribute("aria-label", "Details");
  const chips = el("div", "chips", ...STARTERS.map(([text, words]) => { const b = el("button", "", text); b.type = "button"; b.onclick = () => tapped(words); return b; }));
  const input = el("input"); input.id = "say"; input.placeholder = "Or type it"; input.autocomplete = "off"; input.enterKeyHint = "send"; input.setAttribute("aria-label", "Type instead of talking");
  const send = el("button", "", "Send"); send.type = "submit";
  const form = el("form", "type", input, send);
  root.replaceChildren(
    el("header", "", el("strong", "", "Rally"), drive),
    el("main", "", el("div", "court"), orb, label, said, heard, slot),
    el("footer", "", chips, form, el("p", "demo", note)),
  );

  const show = (m: Mood, text = LABEL[m]) => { mood = m; visual.mood(m); label.textContent = m === "idle" && !canHear ? "Type or tap below" : text; orb.setAttribute("aria-label", m === "idle" ? "Talk to Rally" : m === "listening" ? "I've finished talking" : "Interrupt Rally"); };

  function paint() {
    const f = world.facts();
    document.body.classList.toggle("driving", f.driving);
    drive.textContent = f.driving ? "I'm parked" : "I'm driving";
    const next = f.driving ? null : render(card, memory, f, tapped);
    const saved = f.driving ? null : draftCard(world.drafts, f, sendDraft, dropDraft);
    const invite = !f.driving && inviting ? inviteCard() : null;
    slot.replaceChildren(...[invite, saved, next].filter((x) => x !== null));
    document.body.classList.toggle("carded", slot.childElementCount > 0);
    chips.hidden = f.driving || memory.pending !== null || (invite ?? saved ?? next) !== null && card.show !== "help";
  }

  const newTurn = () => { turn.abort(); turn = new AbortController(); return turn.signal; };

  async function speak(text: string, signal: AbortSignal) {
    said.textContent = text;
    show("speaking");
    await mouth.say(text, signal);
  }

  /** One exchange. Returns false when the conversation should close. */
  async function answer(words: string, signal: AbortSignal, aloud: boolean): Promise<boolean> {
    heard.textContent = `“${words}”`;
    const r = respond(memory, words, world.facts());
    memory = r.memory; card = r.card;
    r.effects.forEach(world.apply);
    inviting = r.effects.some((e) => e.do === "open_invite");
    paint();
    if (aloud) await speak(r.say, signal); else said.textContent = r.say;
    return !r.effects.some((e: Effect) => e.do === "end");
  }

  async function converse(signal: AbortSignal) {
    while (live && ears && !signal.aborted) {
      show("listening");
      mouth.chime("open");
      let words: string | null;
      try {
        words = await ears.listen({ short: expecting(memory) !== "anything", onLevel: visual.level, onClosed: () => { if (live) show("thinking"); }, signal });
      } catch { return deaf(); }
      // An interrupted turn has already been replaced; "done" has not.
      if (signal.aborted && signal.reason !== DONE) return;
      if (signal.aborted) signal = newTurn();
      if (words === null) return close();
      if (!(await answer(words, signal, true))) return close();
      if (signal.aborted) return;
    }
  }

  function close() { live = false; newTurn(); mouth.chime("close"); show("idle"); }
  function deaf() {
    canHear = false; live = false; newTurn(); show("idle");
    heard.textContent = "I can't use the microphone here. Typing and tapping do everything talking does.";
  }

  orb.onclick = async () => {
    mouth.unlock();
    if (mood === "listening") { turn.abort(DONE); return; }
    if (live && mood === "speaking") { const s = newTurn(); return void converse(s); }
    if (live || !ears || !canHear) { if (!canHear) input.focus(); return; }
    live = true;
    const signal = newTurn();
    const f = world.facts();
    // First tap greets and shows who is waiting; coming back mid-question just picks it up.
    if (memory.pending === null) { const g = greet(f); memory = g.memory; card = g.card; paint(); }
    const ready = ears.prepare((x) => { if (x < 1 && mood !== "speaking") label.textContent = `Getting ready, ${Math.round(x * 100)}%`; });
    ready.catch(() => {});
    await speak(memory.lastSaid, signal);
    if (signal.aborted) return;
    show("thinking", "Getting ready");
    try { await ready; } catch { return deaf(); }
    if (!signal.aborted) await converse(signal);
  };

  /** A tap or typed words. If the hands-free conversation is on, it carries on afterwards. */
  async function tapped(words: string) {
    mouth.unlock();
    const signal = newTurn();
    const goOn = await answer(words, signal, live);
    if (signal.aborted) return;
    if (!goOn && live) close();
    else if (live) await converse(signal);
  }

  form.onsubmit = (e) => { e.preventDefault(); const words = input.value.trim(); input.value = ""; if (words) void tapped(words); };
  drive.onclick = () => void tapped(world.facts().driving ? "I'm parked" : "I'm driving");
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && live) close(); });

  function dropDraft(d: Draft) { world.drafts.splice(world.drafts.indexOf(d), 1); paint(); }
  function sendDraft(d: Draft) {
    dropDraft(d);
    const f = world.facts();
    const them = f.players.find((p) => p.id === d.playerId);
    if (d.what === "ask" && them && d.slot !== undefined) {
      world.apply({ do: "ask_player", playerId: them.id, slot: d.slot, courtId: them.courtId });
      card = { show: "asked", playerId: them.id, slot: d.slot, courtId: them.courtId };
      memory = { ...FRESH, about: them.id }; said.textContent = `Asked ${them.firstName}. I'll tell you when they answer.`;
    } else if (d.what === "accept" && d.matchId) {
      world.apply({ do: "accept_ask", matchId: d.matchId });
      card = { show: "match", matchId: d.matchId }; memory = { ...FRESH }; said.textContent = "You're on. You both confirm the evening before.";
    } else if (d.what === "invite") { inviting = true; said.textContent = "Here's a message to send."; }
    else { said.textContent = "Tell me the score, your games first."; memory = { ...FRESH }; card = { show: "none" }; }
    paint();
  }

  paint();
  show("idle");
}

function inviteCard(): HTMLElement {
  const box = el("textarea"); box.id = "invite"; box.rows = 3; box.setAttribute("aria-label", "Your message");
  box.value = "I'm using Rally to find tennis matches nearby. Want to play this week?";
  const copy = el("button", "main", "Copy message"); copy.type = "button";
  copy.onclick = async () => { try { await navigator.clipboard.writeText(box.value); copy.textContent = "Copied"; } catch { box.select(); copy.textContent = "Selected, now copy"; } };
  return el("article", "card", el("h2", "", "Invite a friend"), box, el("p", "note", "You send it, to whoever you choose."), el("div", "choices", copy));
}
