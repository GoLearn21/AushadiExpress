/** The Ticket: who, when, where, and the one thing to do next. The server says what may be done; this draws it. */
import type { MatchAction, Ticket, TimesThatWork } from "@rally/domain/wire";
import type { Screen } from "../../app.js";
import { Refused } from "../../api.js";
import { keep } from "../../cache.js";
import { ask, button, el, link, page, section, tell } from "../../ui.js";
import { againCard } from "./again.js";
import { alone, chips, choice, current, face, line, map, mark, pathOf, rows, stale, stub } from "./parts.js";
import { requestNo, state } from "./queue.js";
import { result } from "./result.js";

const FREE = [["rain", "It's raining"], ["court_closed", "The court is closed"], ["injury", "I'm hurt or ill"], ["felt_unsafe", "It doesn't feel safe"]] as const;
const LATE: Array<[number | null, string]> = [[5, "5 minutes"], [10, "10 minutes"], [15, "15 minutes"], [20, "20 minutes"], [30, "30 minutes"], [null, "Not sure yet"]];
const over = (t: Ticket) => ["declined", "no_answer", "withdrawn", "cancelled", "released", "not_played"].includes(t.status);

export const ticket: Screen = async (root, { app, params, signal }) => {
  const path = pathOf(params.id!), me = await app.me(), town = typeof me === "object" && me ? me.market.name : "";
  let again: () => Promise<void> = async () => {};

  /** Makes a change. The answer is the Ticket as it now is, so it is drawn straight away. */
  const change = async (how: string, body: object, say?: string) => {
    try { const t = await app.api.post<Ticket>(`${path}/${how}`, body); keep(path, t); if (signal.aborted) return; paint(t, null); scrollTo(0, 0); if (say) tell(say); }
    // It moved on while they were looking: show how it is now, and say why.
    catch (e) { if (e instanceof Refused && ["already_done", "too_late", "not_yet", "not_your_turn", "time_gone"].includes(e.code)) await again(); throw e; }
  };

  function paint(t: Ticket, old: string | null) {
    const them = t.opponent.firstName, may = (a: MatchAction) => old === null && t.actions.includes(a);
    const answeringTime = may("accept_time");
    // The first of these is the one filled button.
    const main: Array<[MatchAction, () => HTMLElement]> = [
      ["accept", () => button("I'm in", () => change("accept", {}), { kind: "main" })],
      ["contest", () => button("I was there", () => change("contest", {}), { kind: "main" })],
      ["confirm", () => button("Yes, I'll be there", () => change("confirm", {}), { kind: "main" })],
      ["add_photo", () => link(`/me?back=${encodeURIComponent(`/match/${t.id}`)}`, "Add a photo to confirm", "main")],
      ["here", () => button("I'm here", () => change("here", {}), { kind: "main" })],
      ["report_score", () => link(`/match/${t.id}/score`, t.status === "awaiting_agreement" ? "Check the score" : "Enter the score", "main")],
    ];
    const first = answeringTime ? undefined : main.find(([a]) => may(a));
    // With no signal nobody can tell us it has started, so the phone's own clock lets them write the score down.
    const offline = old && t.kind === "match" && ["on", "confirmed", "awaiting_score"].includes(t.status) && Date.now() >= Date.parse(t.when.startsAt) ? [link(`/match/${t.id}/score`, "Enter the score", "main wide")] : [];
    const more: Array<[MatchAction, string, () => unknown]> = [
      ["late", "I'm running late", late], ["move_court", "Our court is taken", courtTaken], ["propose_time", t.newTime && !t.newTime.mine ? "Suggest a different time" : "Move it to another time", moveIt],
      ["no_show", `${them} didn't come`, noShow], ["cancel", t.status === "waiting_on_them" ? "Take it back" : "Call it off", callOff],
    ];
    const things = more.filter(([a]) => may(a));

    page(root, { title: t.headline, back: "/matches", ...(t.note && { lead: t.note }) }, ...stale(old, () => again()),
      waitingScore,
      ...(t.newTime ? [newTime(t, may)] : []),
      el("article", `card ticket full${over(t) ? " gone" : ""}`, ...stub(t,
        el("div", "who", face(app, t.opponent), el("h2", "", them), mark(t.opponent)), el("p", "level", t.opponent.level),
        el("p", "when", t.date.clock), el("p", "where", map(t.court.name, town)), el("p", "where", `${alone(t.when.words.split(",")[0]!)}, ${t.minutes} minutes`)),
        ...(over(t) || ["settled", "awaiting_agreement", "score_disputed"].includes(t.status) ? [] : [details(t)])),
      ...(first ? [el("div", "acts", first[1](), ...(first[0] === "accept" && may("decline") ? [button("Can't make it", () => change("decline", {}))] : []))] : []), ...offline,
      ...(may("add_photo") ? [el("p", "hint", `So ${them} knows who to look for.`)] : []),
      ...(t.phone ? [contact(t)] : t.status === "confirmed" ? [el("p", "hint", `${them} hasn't added a number.`)] : []),
      after,
      ...(things.length ? [section(t.status === "waiting_on_them" ? "Changed your mind?" : "Something changed?", rows(...things.map(([, text, act]) => button(text, act, { kind: "plain" }))))] : []),
      ...(may("find_another") ? [link("/", "Find someone else", "quiet")] : []),
      ...(may("report_player") ? [link(`/match/${t.id}/report`, "Something's wrong", "aside")] : []));

    void unsent();
    if (old === null) void played(t);

    async function late() {
      const picked = await choice<{ minutes: number | null }>("How late?", (pick) => [el("p", "hint", `I'll tell ${them} now.`), chips(...LATE.map(([minutes, text]) => button(text, () => pick({ minutes }))))]);
      if (picked) await change("late", picked, picked.minutes ? `Told ${them}: about ${picked.minutes} minutes late.` : `Told ${them} you're running late.`);
    }
    async function courtTaken() {
      if (await ask({ title: "Is your court taken?", body: [el("p", "", `I'll move you both to the nearest court that works, and tell ${them} where.`)], yes: "Find another court", no: "Stay here" })) await change("move-court", { from: t.court.id }, `I've told ${them} where to go.`);
    }
    async function moveIt() {
      const { times } = await app.api.get<TimesThatWork>(`${path}/times`, signal);
      const w = await choice<string>(times.length ? "When suits you?" : "No other time fits", (pick) => (times.length
        ? [el("p", "hint", `These suit you both. The match stays as it is until ${them} says yes.`), chips(...times.map((x) => button(alone(x.words), () => pick(x.startsAt))))]
        : [el("p", "", `I can't find another time that suits you and ${them} in the next three weeks. You can add more free times, or call it off.`)]), times.length ? "Leave it as it is" : "Okay");
      if (w) await change("reschedule", { startsAt: w });
    }
    async function noShow() {
      if (await ask({ title: `${them} didn't come?`, body: [el("p", "", `I'm sorry. I'll ask ${them} what happened before anything counts. It won't count against you.`)], yes: "They didn't come", no: "Go back" })) await change("no-show", {});
    }
    async function callOff() {
      const c = t.cancelling;
      if (t.status === "waiting_on_them") { if (await ask({ title: "Take it back?", body: [el("p", "", c?.now ?? "")], yes: "Take it back", no: "Leave it" })) await change("cancel", {}); return; }
      const reason = await choice<string>("Call it off?", (pick) => [
        ...(c ? [el("p", "cost", c.now), el("ul", "ladder", ...c.ladder.map((x) => { const li = el("li", x.now ? "now" : "", el("span", "", x.notice), el("span", "", x.counts)); if (x.now) li.append(el("span", "unseen", ", now")); return li; }))] : []),
        button("I can't make it", () => pick("cant_make_it")),
        ...(c ? [el("p", "hint", c.alwaysFree)] : []), el("div", "taps", ...FREE.map(([id, text]) => button(text, () => pick(id)))),
      ], "Keep the match");
      if (reason) await change("cancel", { reason }, `I've told ${them}.`);
    }
  }

  /** The things that make a first match go wrong when nobody says them. */
  function details(t: Ticket): HTMLElement {
    const them = t.opponent.firstName, c = t.confirm, fact = (name: string, text: string) => [el("dt", "", name), el("dd", "", text)];
    return el("dl", "tear", ...fact("Meet", `At ${t.court.meetAt}`), ...fact("Balls", t.balls), ...fact("Arrive", t.etiquette),
      ...(c ? fact("Confirmed", c.mine && c.theirs ? "Both of you" : c.mine ? `You have. ${them} hasn't yet.` : c.theirs ? `${them} has. You haven't yet.` : `Neither of you yet.${t.actions.includes("confirm") || t.actions.includes("add_photo") ? "" : ` It opens ${c.opens.words}.`}`) : []),
      ...(t.here.mine || t.here.theirs ? fact("At the court", t.here.mine && t.here.theirs ? "Both of you" : t.here.mine ? "You're here" : `${them} is here`) : []));
  }
  function newTime(t: Ticket, may: (a: MatchAction) => boolean): HTMLElement {
    const them = t.opponent.firstName, w = t.newTime!;
    return w.mine ? el("article", "card", el("p", "level", "You asked to move it to"), el("h2", "", alone(w.words)), el("p", "note", `${them} has until ${w.answerBy.words}. Until they say yes, nothing changes.`))
      : el("article", "card", el("p", "level", `${them} asks to move it to`), el("h2", "", alone(w.words)), el("p", "note", `Answer by ${w.answerBy.words}, or it stays as it is.`),
        ...(may("accept_time") ? [el("div", "choices", button("That works", () => change("reschedule/answer", { answer: "accept" }), { kind: "main" }), button("Keep it as it is", () => change("reschedule/answer", { answer: "decline" })))] : []));
  }
  function contact(t: Ticket): HTMLElement {
    const them = t.opponent.firstName, shown = t.phone!.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
    return el("section", "contact", el("p", "", `${them}'s number is ${shown}`), el("div", "acts", link(`tel:${t.phone}`, `Call ${them}`, "quiet"), link(`sms:${t.phone}`, `Text ${them}`, "quiet")));
  }

  /** What only matters once it has been played: the result, and playing again. */
  const after = el("div", "queue"), waitingScore = el("div", "queue");
  async function played(t: Ticket) {
    const shown = t.status === "settled" ? await result(app, t, signal) : [];
    const rematch = t.actions.includes("play_again") && ["settled", "cancelled", "released"].includes(t.status) ? await againCard(app, t, signal) : null;
    if (!signal.aborted) after.replaceChildren(...shown.slice(0, 1), ...(rematch ? [rematch] : []), ...shown.slice(1),
      ...(["awaiting_agreement", "score_disputed"].includes(t.status) && !t.actions.includes("report_score") ? [link(`/match/${t.id}/score`, "See the score", "quiet")] : []));
  }
  async function unsent() {
    const e = (await app.outbox.list()).find((x) => x.matchId === params.id);
    if (!signal.aborted) waitingScore.replaceChildren(...(e ? [el("article", "card", el("h2", "", state(app, e).title), el("p", "when", e.words), ...requestNo(e), el("div", "choices", link(`/match/${e.matchId}/score`, "See the score", "quiet")))] : []));
  }
  app.outbox.watch(() => void unsent(), signal);
  again = await current<Ticket>(app, path, signal, paint);
};
