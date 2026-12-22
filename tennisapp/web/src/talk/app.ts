/**
 * The Talk screen. One turn at a time: Rally speaks, then listens, then speaks.
 * What to say and do is decided by the domain's `respond`; this file only runs the turn.
 * Tapping a button and typing go through the same path as speech.
 *
 * Every turn owns an AbortController. Starting another turn aborts it, and an aborted turn does
 * nothing more: words said to an old question must never answer a new one.
 */
import { expecting, greet, respond, type Card, type Memory } from "@rally/domain/voice/brain";
import { ball, type Mood } from "./ball.js";
import { el, inviteCard, quickReplies, render, type Choice } from "./cards.js";
import type { World } from "./demo.js";
import type { Ears } from "./ears.js";
import type { Mouth } from "./mouth.js";

const LABEL: Record<Mood, string> = { idle: "Tap to talk", listening: "Listening", thinking: "One second", speaking: "Tap to interrupt" };
const NAME: Record<Mood, string> = { idle: "Talk to Rally", listening: "I've finished talking", thinking: "Stop", speaking: "Interrupt Rally" };
const STARTERS: Choice[] = [["Find me a match", "find me a match"], ["What's next?", "what's my next match"], ["My record", "how am I doing"], ["Invite a friend", "invite a friend"]];
/** How much quiet means "finished". Cutting people off is worse than a short wait (research/22). */
const QUIET = { answer: 900, open: 1300, driving: 1600 };

const met = {
  before() { try { return localStorage.getItem("rally-met") !== null; } catch { return false; } },
  now() { try { localStorage.setItem("rally-met", "1"); } catch { /* a private window greets again */ } },
};

export function startTalk(root: HTMLElement, { ears, mouth, world, note }: { ears: Ears | null; mouth: Mouth; world: World; note: string }) {
  const opening = greet(world.facts(), [], !met.before());
  let memory: Memory = opening.memory;
  let card: Card = opening.card;
  let live = false;              // the hands-free conversation is on
  let turn = new AbortController();
  let finish = new AbortController(); // "I've finished talking", for the turn that is listening
  let mood: Mood = "idle";
  let greeted = false;
  let inviting = false;
  let canHear = ears !== null;   // false only once the phone has refused the microphone
  let ready: Promise<void> | null = null;

  const drive = el("button", "drive"); drive.type = "button";
  const orb = el("button", "ball"); orb.type = "button";
  const visual = ball(orb);
  const label = el("p", "label"); label.id = "talk-label"; orb.setAttribute("aria-describedby", "talk-label");
  const end = el("button", "end", "End"); end.type = "button";
  // Beside a card only the question is shown; screen readers get the whole sentence.
  const said = el("p", "said"); said.setAttribute("aria-hidden", "true");
  const whole = el("p", "unseen"); whole.setAttribute("aria-live", "polite");
  const heard = el("p", "heard");
  const slot = el("section", "slot"); slot.setAttribute("aria-label", "Details");
  const chips = el("div", "chips");
  const input = el("input"); input.id = "say"; input.placeholder = "Or type it"; input.autocomplete = "off"; input.enterKeyHint = "send"; input.setAttribute("aria-label", "Type instead of talking");
  const send = el("button", "", "Send"); send.type = "submit";
  const form = el("form", "type", input, send);
  const main = el("main", "", el("div", "court"), orb, el("div", "status", label, end), said, whole, heard, slot);
  const invite = inviteCard();
  root.replaceChildren(el("header", "", el("h1", "", "Rally"), drive), main, el("footer", "", chips, form, el("p", "demo", note)));

  function show(m: Mood, text = LABEL[m]) {
    mood = m; visual.mood(m);
    label.textContent = m === "idle" && !canHear ? "Type or tap below" : text;
    orb.setAttribute("aria-label", NAME[m]);
    end.hidden = !live;
  }
  function tell(full: string, brief = full) {
    said.textContent = card.show === "none" || card.show === "help" ? full : brief;
    // Its own voice is already saying it; two voices at once help nobody.
    whole.setAttribute("aria-live", live ? "off" : "polite");
    whole.textContent = full;
  }

  function paint() {
    const f = world.facts();
    const refocus = slot.contains(document.activeElement) || chips.contains(document.activeElement);
    document.body.classList.toggle("driving", f.driving);
    drive.textContent = f.driving ? "I'm parked" : "I'm driving";
    drive.hidden = !canHear && !f.driving;
    const next = f.driving ? null : inviting ? invite : render(card, memory, f, tapped);
    slot.replaceChildren(...(next ? [next] : []));
    document.body.classList.toggle("carded", next !== null);
    const offer = f.driving ? [] : next === null || card.show === "help" ? quickReplies(memory, f) ?? [...(f.saved.length ? [[`Check ${f.saved.length} saved`, "what's saved"] as Choice] : []), ...STARTERS] : [];
    chips.replaceChildren(...offer.map(([text, words]) => { const b = el("button", "", text); b.type = "button"; b.onclick = () => void tapped(words); return b; }));
    if (refocus) { const h = slot.querySelector<HTMLElement>("h2"); if (h) { h.tabIndex = -1; h.focus(); } else orb.focus(); }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", f.driving ? "#000000" : getComputedStyle(document.documentElement).getPropertyValue("--clay").trim());
  }

  const newTurn = () => { turn.abort(); turn = new AbortController(); return turn.signal; };

  async function speak(text: string, signal: AbortSignal) {
    show("speaking");
    await mouth.say(text, signal);
  }

  /** One exchange. Returns false when the conversation should close. */
  async function answer(words: string, signal: AbortSignal): Promise<boolean> {
    heard.textContent = `“${words}”`;
    const r = respond(memory, words, world.facts());
    memory = r.memory; card = r.card; greeted = true;
    r.effects.forEach(world.apply);
    inviting = r.effects.some((e) => e.do === "open_invite");
    paint(); tell(r.say, r.brief);
    if (live) await speak(r.say, signal);
    return !r.effects.some((e) => e.do === "end");
  }

  /** Loads the listening model once, in the background, and shows the wait honestly. */
  function getReady() {
    ready ??= ears!.prepare((x) => {
      if (x >= 1) return;
      heard.textContent = "One-time setup, up to 50 MB. Your voice stays on this phone. You can type meanwhile.";
      if (live && mood === "thinking") label.textContent = `Getting ready, ${Math.round(x * 100)}%`;
    }).then(() => { if (heard.textContent?.startsWith("One-time")) heard.textContent = ""; });
    ready.catch(() => { ready = null; });
    return ready;
  }

  async function converse(signal: AbortSignal) {
    let silences = 0;
    while (live && ears && !signal.aborted) {
      let words: string | null;
      try {
        show("thinking", "Getting ready");
        await getReady();
        if (signal.aborted) return;
        show("listening"); mouth.chime("open");
        finish = new AbortController();
        const { driving } = world.facts();
        words = await ears.listen({
          quietMs: driving ? QUIET.driving : expecting(memory) === "anything" ? QUIET.open : QUIET.answer,
          onLevel: visual.level, onClosed: () => { if (!signal.aborted) show("thinking"); },
          finish: finish.signal, signal,
        });
      } catch (e) { if (!signal.aborted) cannotHear(e); return; }
      if (signal.aborted) return;
      if (words === null) {
        // At the wheel sound is the only channel, so say what is happening before going quiet.
        if (!world.facts().driving) return close();
        if (++silences > 1) { await speak("Tap anywhere when you want me.", signal); if (!signal.aborted) close(); return; }
        await speak(memory.lastSaid, signal);
        continue;
      }
      silences = 0;
      const goOn = await answer(words, signal);
      if (signal.aborted) return;
      if (!goOn) return close();
    }
  }

  function close() { live = false; newTurn(); mouth.chime("close"); show("idle"); void awake(false); }

  function cannotHear(e: unknown) {
    const refused = e instanceof DOMException && ["NotAllowedError", "NotFoundError", "SecurityError"].includes(e.name) || !navigator.mediaDevices;
    if (refused) canHear = false;
    close(); card = { show: "none" };
    if (refused && world.facts().driving) world.apply({ do: "driving", on: false });
    paint(); show("idle", refused ? undefined : "Tap to try again");
    tell(refused ? "I can't use the microphone here. Typing and tapping do everything talking does." : "Listening didn't start. Tap to try again, or type.");
  }

  /** Starts the hands-free conversation, with a greeting or with something already tapped. */
  async function begin(words: string | null) {
    live = true;
    void awake(true);
    const signal = newTurn();
    getReady().catch(() => {}); // converse() awaits it and deals with a failure
    if (words !== null) { if (!(await answer(words, signal))) { if (!signal.aborted) close(); return; } }
    else {
      // The first tap says what is on screen; later ones pick up an open question or start afresh.
      if (greeted && memory.pending === null) {
        const f = world.facts();
        if (f.saved.length && !f.driving) { await answer("what's saved", signal); if (!signal.aborted) await converse(signal); return; }
        const g = greet(f, memory.handled); memory = g.memory; card = g.card; inviting = false; heard.textContent = ""; paint(); tell(g.say, g.brief);
      }
      greeted = true; met.now();
      await speak(memory.lastSaid, signal);
    }
    if (!signal.aborted) await converse(signal);
  }

  function press() {
    mouth.unlock();
    if (mood === "listening") return finish.abort();
    if (mood === "speaking" && live) return void converse(newTurn());
    if (mood === "thinking") return close();
    if (!canHear) return input.focus();
    void begin(null);
  }
  orb.onclick = press;
  end.onclick = close;
  // Driving, the whole screen is the button.
  main.onclick = (e) => { if (world.facts().driving && !orb.contains(e.target as Node)) press(); };

  /** A tap or typed words. If the hands-free conversation is on, it carries on afterwards. */
  async function tapped(words: string) {
    mouth.unlock();
    const signal = newTurn();
    const goOn = await answer(words, signal);
    if (signal.aborted) return;
    if (!live) show("idle"); else if (!goOn) close(); else await converse(signal);
  }

  form.onsubmit = (e) => { e.preventDefault(); const words = input.value.trim(); input.value = ""; if (words) void tapped(words); };
  drive.onclick = () => {
    if (world.facts().driving) return void tapped("I'm parked");
    // Driving mode is voice only, so it starts talking and listening straight away.
    mouth.unlock(); void begin("I'm driving");
  };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && live) close(); });
  // Never listen from a pocket or behind another app.
  document.addEventListener("visibilitychange", () => { if (document.hidden && live) close(); });

  let lock: WakeLockSentinel | null = null;
  async function awake(on: boolean) {
    try {
      if (!on) { await lock?.release(); lock = null; }
      else { const got = await navigator.wakeLock?.request("screen") ?? null; if (live) lock = got; else await got?.release(); }
    } catch { /* the phone may say no; the conversation still works */ }
  }

  paint(); tell(opening.say, opening.brief);
  show("idle");
}
