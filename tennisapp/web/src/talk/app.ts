/**
 * The Talk screen. One turn at a time: Rally speaks, then listens, then speaks.
 * What to say and do is decided behind `Talk`; this file only runs the turn.
 * Tapping a button and typing go through the same path as speech.
 *
 * Every turn owns an AbortController. Starting another turn aborts it, and an aborted turn does
 * nothing more: words said to an old question must never answer a new one.
 */
import type { Turn } from "@rally/domain/voice/view";
import { ball, type Mood } from "./ball.js";
import { chip, el, inviteCard, render, type LoadPhoto } from "./cards.js";
import type { Ears } from "./ears.js";
import type { Mouth } from "./mouth.js";
import type { Talk } from "./talk.js";

const LABEL: Record<Mood, string> = { idle: "Tap to talk", listening: "Listening", thinking: "One second", speaking: "Tap to interrupt" };
const NAME: Record<Mood, string> = { idle: "Talk to Rally", listening: "I've finished talking", thinking: "Stop", speaking: "Interrupt Rally" };
/** How much quiet means "finished". Cutting people off is worse than a short wait (research/22). */
const QUIET = { answer: 900, open: 1300, driving: 1600 };

export type TalkScreen = {
  ears: Ears | null; mouth: Mouth; talk: Talk;
  /** A line under everything, e.g. that this is a demo. */
  note?: string;
  photo?: LoadPhoto;
  inviteLink?: () => Promise<string>;
  /** Shown at the end of the header. */
  menu?: Node[];
  /** Settles anything that has to be asked before the microphone first opens. Runs once, on the first tap. */
  before?: () => Promise<void>;
};

/** Returns a function that takes the screen down. */
export function startTalk(root: HTMLElement, { ears, mouth, talk, note, photo, inviteLink = async () => location.origin, menu = [], before }: TalkScreen): () => void {
  let now: Turn | null = null;
  let driving = false;
  let live = false;              // the hands-free conversation is on
  let turn = new AbortController();
  let finish = new AbortController(); // "I've finished talking", for the turn that is listening
  let mood: Mood = "idle";
  let greeted = false;
  let settled = before === undefined;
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
  const input = el("input"); input.id = "say"; input.placeholder = "Or type it"; input.autocomplete = "off"; input.maxLength = 300; input.enterKeyHint = "send"; input.setAttribute("aria-label", "Type instead of talking");
  const send = el("button", "", "Send"); send.type = "submit";
  const form = el("form", "type", input, send);
  const main = el("main", "", el("div", "court"), orb, el("div", "status", label, end), said, whole, heard, slot);
  let invite: HTMLElement | null = null;
  root.className = "talk";
  root.replaceChildren(el("header", "", el("h1", "", "Rally"), drive, ...menu), main, el("footer", "", chips, form, ...(note ? [el("p", "demo", note)] : [])));

  function show(m: Mood, text = LABEL[m]) {
    mood = m; visual.mood(m);
    label.textContent = m === "idle" && !canHear ? "Type or tap below" : text;
    orb.setAttribute("aria-label", NAME[m]);
    end.hidden = !live;
  }
  function tell(full: string, brief = full) {
    said.textContent = brief;
    // Its own voice is already saying it; two voices at once help nobody.
    whole.setAttribute("aria-live", live ? "off" : "polite");
    whole.textContent = full;
  }

  function paint(t: Turn | null) {
    const refocus = slot.contains(document.activeElement) || chips.contains(document.activeElement);
    if (t) driving = t.driving;
    document.body.classList.toggle("driving", driving);
    drive.textContent = driving ? "I'm parked" : "I'm driving";
    drive.hidden = !canHear && !driving;
    const next = driving || !t ? null : t.invite ? (invite ??= inviteCard(inviteLink)) : t.card && render(t.card, (w) => void tapped(w), photo);
    slot.replaceChildren(...(next ? [next] : []));
    document.body.classList.toggle("carded", next !== null);
    chips.replaceChildren(...(t && !t.invite ? t.chips.map((c) => chip(c, (w) => void tapped(w))) : []));
    if (refocus) { const h = slot.querySelector<HTMLElement>("h2"); if (h) { h.tabIndex = -1; h.focus(); } else orb.focus(); }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", driving ? "#000000" : getComputedStyle(document.documentElement).getPropertyValue("--clay").trim());
  }
  function take(t: Turn) {
    now = t;
    heard.textContent = t.heard ? `“${t.heard}”` : "";
    paint(t); tell(t.say, t.brief);
  }

  const newTurn = () => { turn.abort(); turn = new AbortController(); return turn.signal; };

  async function speak(text: string, signal: AbortSignal) {
    show("speaking");
    await mouth.say(text, signal);
  }

  /** One exchange. Returns false when the conversation should close. */
  async function answer(words: string, signal: AbortSignal, typed: boolean): Promise<boolean> {
    heard.textContent = `“${words}”`;
    show("thinking");
    let t: Turn;
    try { t = await talk.say(words, { typed }); }
    catch (e) {
      if (signal.aborted) return false;
      // Nothing was done. Say that, keep the screen, and leave the words where they can be sent again.
      const why = e instanceof Error && e.message ? e.message : "I couldn't reach Rally. Nothing was sent.";
      tell(why); if (typed) input.value = words;
      if (live) await speak(why, signal);
      return false;
    }
    greeted = true;
    // An answer to something they have already talked over is still what is true now, so it is shown
    // but never spoken.
    if (signal.aborted) { if (!now || t.turn > now.turn) take(t); return false; }
    take(t);
    if (live) await speak(t.say, signal);
    return !t.end;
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
        words = await ears.listen({
          quietMs: driving ? QUIET.driving : now?.expecting === "anything" ? QUIET.open : QUIET.answer,
          onLevel: visual.level, onClosed: () => { if (!signal.aborted) show("thinking"); },
          finish: finish.signal, signal,
        });
      } catch (e) { if (!signal.aborted) cannotHear(e); return; }
      if (signal.aborted) return;
      if (words === null) {
        // At the wheel sound is the only channel, so say what is happening before going quiet.
        if (!driving) return close();
        if (++silences > 1) { await speak("Tap anywhere when you want me.", signal); if (!signal.aborted) close(); return; }
        await speak(now?.say ?? "", signal);
        continue;
      }
      silences = 0;
      const goOn = await answer(words, signal, false);
      if (signal.aborted) return;
      if (!goOn) return close();
    }
  }

  function close() { live = false; newTurn(); mouth.chime("close"); show("idle"); void awake(false); }

  function cannotHear(e: unknown) {
    const refused = e instanceof DOMException && ["NotAllowedError", "NotFoundError", "SecurityError"].includes(e.name) || !navigator.mediaDevices;
    if (refused) canHear = false;
    close();
    if (refused && driving) { void tapped("I'm parked"); return; }
    paint(now); // whatever is being asked can still be tapped
    show("idle", refused ? undefined : "Tap to try again");
    tell(refused ? "I can't use the microphone here. Typing and tapping do everything talking does." : "Listening didn't start. Tap to try again, or type.");
  }

  /** Starts the hands-free conversation, with a greeting or with something already tapped. */
  async function begin(words: string | null) {
    if (!settled) { settled = true; await before!(); }
    live = true;
    void awake(true);
    const signal = newTurn();
    getReady().catch(() => {}); // converse() awaits it and deals with a failure
    if (words !== null) { if (!(await answer(words, signal, true))) { if (!signal.aborted) close(); return; } }
    else {
      // The first tap says what is on screen; later ones pick up an open question or start afresh.
      if (!now || greeted && now.expecting === "anything") {
        if (now?.saved && !driving) { await answer("what's saved", signal, true); if (!signal.aborted) await converse(signal); return; }
        show("thinking");
        if (!(await opened())) { if (!signal.aborted) close(); return; }
        if (signal.aborted) return;
      }
      greeted = true;
      await speak(now!.say, signal);
    }
    if (!signal.aborted) await converse(signal);
  }
  async function opened(): Promise<boolean> {
    try { take(await talk.open()); return true; }
    catch (e) { tell(e instanceof Error && e.message ? e.message : "I can't reach Rally right now. Tap to try again."); return false; }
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
  main.onclick = (e) => { if (driving && !orb.contains(e.target as Node)) press(); };

  /** A tap or typed words. If the hands-free conversation is on, it carries on afterwards. */
  async function tapped(words: string) {
    mouth.unlock();
    const signal = newTurn();
    const goOn = await answer(words, signal, true);
    if (signal.aborted) return;
    if (!live) show("idle"); else if (!goOn) close(); else await converse(signal);
  }

  form.onsubmit = (e) => { e.preventDefault(); const words = input.value.trim(); input.value = ""; if (words) void tapped(words); };
  drive.onclick = () => {
    if (driving) return void tapped("I'm parked");
    // Driving mode is voice only, so it starts talking and listening straight away. The screen
    // empties at once: that must not wait for a signal.
    driving = true; paint(null); mouth.unlock(); void begin("I'm driving");
  };
  const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && live) close(); };
  // Never listen from a pocket or behind another app.
  const hidden = () => { if (document.hidden && live) close(); };
  document.addEventListener("keydown", escape);
  document.addEventListener("visibilitychange", hidden);

  let lock: WakeLockSentinel | null = null;
  async function awake(on: boolean) {
    try {
      if (!on) { await lock?.release(); lock = null; }
      else { const got = await navigator.wakeLock?.request("screen") ?? null; if (live) lock = got; else await got?.release(); }
    } catch { /* the phone may say no; the conversation still works */ }
  }

  paint(null); show("idle");
  void opened();
  return () => {
    if (live) close(); else newTurn();
    document.removeEventListener("keydown", escape); document.removeEventListener("visibilitychange", hidden);
    document.body.classList.remove("driving", "carded");
  };
}
