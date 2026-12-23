/**
 * Every message is a row first. Services call `notify`; only the drain (services/messages.ts) talks to
 * a provider. Words live here, once, so a message can be read before anything is sent.
 */
import { ulid } from "ulid";
import type { Ctx } from "./capability.js";

type P = Record<string, string | number>;
const text = <K extends string>(title: (p: Record<K, string | number>) => string, body: (p: Record<K, string | number>) => string) => ({ title, body });

/** Names and times are filled in by the server. Never a level, a miss, or a reason someone said no. */
export const TEMPLATES = {
  asked_to_play: text<"name" | "when" | "court">((p) => `${p.name} wants to play`, (p) => `${p.when}, ${p.court}. Can you make it?`),
  ask_accepted: text<"name" | "when" | "court">((p) => `${p.name} said yes`, (p) => `You're on: ${p.when}, ${p.court}.`),
  ask_declined: text<"name">((p) => `${p.name} can't make it`, () => "Want me to find someone else?"),
  ask_expired: text<"name">((p) => `No answer from ${p.name}`, () => "Want me to find someone else?"),
  offer_ready: text<"name" | "when">((p) => `${p.name} is free ${p.when}`, () => "Shall I ask them?"),
  confirm_please: text<"name" | "when" | "by">((p) => `Still on with ${p.name}?`, (p) => `${p.when}. Tap to confirm by ${p.by}.`),
  both_confirmed: text<"name" | "when" | "court">((p) => `It's on with ${p.name}`, (p) => `${p.when}, ${p.court}. You can see each other's number now.`),
  match_released: text<"name">(() => "Your match is off", (p) => `${p.name} didn't confirm. Nothing you did. Want another one?`),
  you_went_silent: text<"name">(() => "Your match was released", (p) => `You didn't confirm with ${p.name} in time. Cancelling is always better than silence.`),
  match_cancelled: text<"name" | "when">((p) => `${p.name} had to cancel`, (p) => `${p.when} is off. Nothing you did. Want another one?`),
  /** Says nothing about who, for when they have left Rally. */
  match_off: text<"when">(() => "Your match is off", (p) => `${p.when} is off. Nothing you did. Want another one?`),
  running_late: text<"name" | "minutes">((p) => `${p.name} is running late`, (p) => p.minutes ? `About ${p.minutes} minutes.` : "They're on the way."),
  new_time: text<"name" | "when">((p) => `${p.name} asks to move your match`, (p) => `To ${p.when}. Does that work?`),
  new_time_yes: text<"name" | "when" | "court">((p) => `${p.name} is fine with the new time`, (p) => `${p.when}, ${p.court}.`),
  new_time_no: text<"name" | "when">((p) => `${p.name} can't do the new time`, (p) => `Your match is still ${p.when}.`),
  score_to_agree: text<"name" | "score">((p) => `${p.name} sent the score`, (p) => `${p.score}. Is that right?`),
  score_settled: text<"name">((p) => `Score agreed with ${p.name}`, () => "Same time next week?"),
  score_disputed: text<"name">(() => "Your scores don't match", (p) => `You and ${p.name} sent different scores. A person will look. You don't need to do anything.`),
  no_show_reported: text<"name" | "when">(() => "Did you miss a match?", (p) => `${p.name} says you weren't there ${p.when}. If that's wrong, tap within 72 hours and tell us.`),
  matching_paused: text<never>(() => "Your matching is paused", () => "Two missed matches in a year. If that's wrong, tap to tell us. We'll be in touch either way."),
  matching_on_hold: text<never>(() => "Your matching is paused", () => "We'd like to talk with you first. We'll be in touch."),
  matching_back: text<never>(() => "Your matching is back on", () => "Good to have you back. We're looking for your next match."),
  still_free: text<never>(() => "Still free the same times?", () => "One tap keeps your matches coming."),
  rain_likely: text<"name" | "when">(() => "Rain looks likely", (p) => `${p.when} with ${p.name}. You can call it off with no mark against either of you.`),
  court_moved: text<"name" | "court" | "meet">((p) => `Your match is now at ${p.court}`, (p) => `${p.name} found the other court taken. Meet at ${p.meet}.`),
  // The Operator
  op_first_offer_overdue: text<"player">(() => "First offer overdue", (p) => `Player ${p.player}`),
  op_dispute: text<"match">(() => "Score dispute", (p) => `Match ${p.match}`),
  op_no_show: text<"match">(() => "No-show disputed", (p) => `Match ${p.match}`),
  op_report: text<"severity" | "category" | "report">((p) => `Report: ${p.severity}`, (p) => `${p.category}, ${p.report}`),
  op_paused: text<"player">(() => "Player paused", (p) => `Two no-shows: ${p.player}`),
  op_starved: text<"player">(() => "Player has nobody left", (p) => `Player ${p.player}`),
  op_digest: text<"count" | "list">((p) => (Number(p.count) === 1 ? "1 thing is waiting for you" : `${p.count} things are waiting for you`), (p) => String(p.list)),
  op_job_failed: text<"job" | "error">((p) => `Job failed: ${p.job}`, (p) => String(p.error)),
} as const;
export type Template = keyof typeof TEMPLATES;
type Params<T extends Template> = Parameters<(typeof TEMPLATES)[T]["body"]>[0] & Parameters<(typeof TEMPLATES)[T]["title"]>[0];

export type Message<T extends Template> = {
  /** A Player's id, or "operator" for whoever runs this Market. */
  to: string;
  template: T;
  params: Params<T>;
  /** Where a tap goes, e.g. "/match/01J…". */
  link: string;
  urgent?: boolean;
  /** Sending the same key twice writes one row. */
  once?: string;
  marketId?: string;
};

export async function notify<T extends Template>(ctx: Ctx, m: Message<T>): Promise<void> {
  const operator = m.to === "operator";
  let channel = "operator", market = m.marketId ?? ctx.marketId;
  if (!operator) {
    const [p] = await ctx.sql<{ market_id: string; push: boolean; sms: boolean; gone: boolean }[]>`
      select market_id, deleted_at is not null as gone, sms_ok and phone is not null as sms,
        exists (select from push_subscription s where s.player_id = player.id and s.gone_at is null) as push
      from player where id = ${m.to}`;
    if (!p || p.gone) return;
    market = p.market_id;
    channel = p.push ? "web_push" : p.sms ? "sms" : "email";
  }
  if (!market) throw new Error(`notification ${m.template} has no Market`);
  await ctx.sql`insert into notification_delivery ${ctx.sql({
    id: ulid(), market_id: market, player_id: operator ? null : m.to, channel, template: m.template,
    params: ctx.sql.json(m.params as P as never), link: m.link, urgent: m.urgent ?? false,
    next_try_at: ctx.now, dedupe_key: m.once ?? null, origin_req_id: ctx.reqId, created_at: ctx.now,
  })} on conflict (dedupe_key) do nothing`;
}
export const render = (template: Template, params: P): { title: string; body: string } => {
  const t = TEMPLATES[template] as { title: (p: P) => string; body: (p: P) => string };
  return { title: t.title(params), body: t.body(params) };
};
