/**
 * The conversation, held on the server. One turn is one transaction: read the facts, decide what to
 * say, do it, and only then say it was done. If the world has moved, what is said changes with it.
 */
import type { TransactionSql } from "postgres";
import { ulid } from "ulid";
import { SLOTS_PER_DAY, minuteOf, slots, type Mask } from "@rally/domain/availability";
import { greet, respond, sameSaved, type Card, type Effect, type Facts, type Memory, type Reply, type Saved } from "@rally/domain/voice/brain";
import { viewTurn, type Turn } from "@rally/domain/voice/view";
import { isoDay, slotToInstant } from "@rally/domain/zone";
import { spend, type PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import { Refusal, refuse } from "../refusal.js";
import { addSpoken } from "./availability.js";
import { factsFor, type StoredSaved } from "./facts.js";
import * as matches from "./matches.js";
import { keepLooking, settleOffer } from "./offers.js";
import { block, reportPlayer } from "./safety.js";
import { report } from "./scores.js";

/** What was last said and shown, so a phone that lost the answer gets the same one again. */
type State = { memory: Memory; say: string; brief: string; card: Card };
type Row = { turn: number; memory: unknown; driving: boolean; at: Date };

/** Free times are big integers, which JSON has no word for. */
const pack = (s: State) => JSON.parse(JSON.stringify(s, (_, v: unknown) => (typeof v === "bigint" ? { $mask: v.toString(16) } : v))) as object;
const unpack = (x: unknown): State => JSON.parse(JSON.stringify(x), (_, v: unknown) =>
  typeof v === "object" && v !== null && "$mask" in v ? BigInt(`0x${String(v.$mask)}`) : v) as State;

const RESUME_MS = 30 * 60_000, STILL_DRIVING_MS = 2 * 3_600_000;

async function photosFor(ctx: PlayerCtx, f: Facts): Promise<(id: string) => string | null> {
  const ids = [...new Set([...f.matches.map((m) => m.opponentId), ...(f.suggested ? [f.suggested.player.id] : [])])];
  const have = ids.length ? await ctx.sql<{ player_id: string }[]>`select player_id from player_photo where player_id in ${ctx.sql(ids)}` : [];
  return (id) => (have.some((r) => r.player_id === id) ? `/v1/photos/${id}` : null);
}
const view = async (ctx: PlayerCtx, turn: number, heard: string | null, r: State & { effects?: Effect[] }, f: Facts): Promise<Turn> =>
  viewTurn(turn, heard, r, f, await photosFor(ctx, f));

async function save(ctx: PlayerCtx, turn: number, { memory, say, brief, card }: State, driving: boolean) {
  const row = { player_id: ctx.playerId, turn, memory: ctx.sql.json(pack({ memory, say, brief, card }) as never), driving, at: ctx.now };
  await ctx.sql`insert into conversation ${ctx.sql(row)} on conflict (player_id) do update set turn = excluded.turn, memory = excluded.memory, driving = excluded.driving, at = excluded.at`;
}
const load = async (ctx: PlayerCtx): Promise<Row | null> => {
  // So a first conversation opened twice is still one conversation. Not the Player's row: two people talking to each other would each hold their own and wait for the other's.
  await ctx.sql`select pg_advisory_xact_lock(hashtext(${`talk:${ctx.playerId}`}))`;
  return (await ctx.sql<Row[]>`select turn, memory, driving, at from conversation where player_id = ${ctx.playerId}`)[0] ?? null;
};

/** Opens the screen: picks up an unanswered question, or starts with whoever is waiting. */
export async function open(ctx: PlayerCtx): Promise<Turn> {
  const row = await load(ctx), age = row ? ctx.now.getTime() - row.at.getTime() : Infinity;
  const driving = row !== null && row.driving && age < STILL_DRIVING_MS;
  const facts = await factsFor(ctx, driving), was = row && unpack(row.memory);
  if (row && was?.memory.pending && age < RESUME_MS && was.memory.day === facts.today) return view(ctx, row.turn, null, was, facts);
  const opening = greet(facts, was?.memory.day === facts.today ? was.memory.handled : [], row === null);
  const turn = (row?.turn ?? 0) + 1;
  await save(ctx, turn, opening, driving);
  return view(ctx, turn, null, opening, facts);
}

export async function take(ctx: PlayerCtx, input: { turn: number; heard: string; typed: boolean }): Promise<Turn> {
  await spend(ctx, ctx.playerId, "turns");
  const row = await load(ctx);
  if (!row) return open(ctx);
  const driving = row.driving && ctx.now.getTime() - row.at.getTime() < STILL_DRIVING_MS;
  let facts = await factsFor(ctx, driving);
  const was = unpack(row.memory);
  // "Yes" to a screen that has since changed must not answer the new one.
  if (input.turn !== row.turn) refuse("stale_turn", await view(ctx, row.turn, null, was, facts));

  let reply = respond(was.memory, input.heard, facts);
  if (reply.effects.length) {
    const before = facts, first = reply;
    try {
      // All of it or none of it: a half-done turn would have to be explained.
      await (ctx.sql as unknown as TransactionSql).savepoint(async (sql) => { for (const e of first.effects) await perform({ ...ctx, sql, source: "talk" }, e, before); });
      facts = await factsFor(ctx, first.effects.reduce((d, e) => (e.do === "driving" ? e.on : d), driving));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      facts = await factsFor(ctx, driving);
      reply = instead(was.memory, first, e, facts);
    }
  }
  const passed = was.memory.pending?.kind === "offer" ? was.memory.pending.offer.player.id : null;
  if (passed && reply.memory.passedOn.includes(passed)) await settleOffer(ctx, ctx.playerId, passed, "declined");

  const turn = row.turn + 1;
  await save(ctx, turn, reply, facts.driving);
  await emit(ctx, "turn_taken", { heard_as: reply.heardAs, misses: reply.memory.misses, driving: facts.driving, typed: input.typed, effects: reply.effects.map((e) => e.do) });
  return view(ctx, turn, input.heard, reply, facts);
}

/** Nothing was done, so say so, and if a time has gone go straight to the next one. */
function instead(before: Memory, tried: Reply, e: Refusal, f: Facts): Reply {
  const asked = tried.effects.find((x) => x.do === "ask_player");
  if (asked && (e.code === "time_gone" || e.code === "busy_then") && before.pending?.kind === "offer") {
    const next = respond(before, "someone else", f);
    return { ...next, say: `${e.say} ${next.say}`, brief: `${e.say} ${next.brief}`, effects: [], heardAs: tried.heardAs, memory: { ...next.memory, lastSaid: `${e.say} ${next.say}` } };
  }
  const say = `That didn't go through. ${e.say}`;
  return { memory: { ...before, pending: null, misses: 0, lastSaid: say, day: f.today }, say, brief: say, card: { show: "none" }, effects: [], heardAs: tried.heardAs };
}

async function perform(ctx: PlayerCtx, e: Effect, f: Facts): Promise<void> {
  const at = (slot: number) => slotToInstant(slot, f.today, ctx.market.timezone);
  switch (e.do) {
    case "ask_player": await matches.ask(ctx, { playerId: e.playerId, startsAt: at(e.slot), facilityId: e.courtId, source: f.suggested?.player.id === e.playerId ? "offer" : "talk" }); return;
    case "accept_ask": return matches.accept(ctx, e.matchId);
    case "decline_ask": return matches.decline(ctx, e.matchId);
    case "cancel_match": return matches.cancel(ctx, e.matchId, "cant_make_it");
    case "tell_running_late": return matches.runningLate(ctx, e.matchId, e.minutes);
    case "submit_score": await report(ctx, { matchId: e.matchId, mine: { outcome: "completed", sets: e.sets }, sure: true }); return; // "You beat Maya. Right?" has already been answered
    case "save_availability": return addSpoken(ctx, e.mask);
    case "keep_looking": return keepLooking(ctx, e.mask === null ? null : windows(e.mask, f.today));
    case "block": return e.report ? reportPlayer(ctx, { otherId: e.playerId, category: "other" }) : block(ctx, e.playerId);
    case "save_for_later": {
      if (f.saved.some((x) => sameSaved(x, e.item))) await dropSaved(ctx, e.item);
      const item: StoredSaved = e.item.what === "ask" ? { what: "ask", playerId: e.item.playerId, startsAt: at(e.item.slot).toISOString() } : e.item;
      await ctx.sql`insert into saved_item ${ctx.sql({ id: ulid(), player_id: ctx.playerId, item: ctx.sql.json(item as never), at: ctx.now })}`;
      return;
    }
    case "drop_saved": return dropSaved(ctx, e.item);
    case "driving": case "open_invite": case "end": return;
  }
}
async function dropSaved(ctx: PlayerCtx, item: Saved) {
  const same = item.what === "ask" ? { what: "ask", playerId: item.playerId } : item.what === "invite" ? { what: "invite" } : { what: item.what, matchId: item.matchId };
  await ctx.sql`delete from saved_item where player_id = ${ctx.playerId} and item @> ${ctx.sql.json(same)}`;
}

/** A mask as real dates, so it means the same thing tomorrow. */
export function windows(mask: Mask, today: number): Array<{ date: string; from: number; to: number }> {
  const out: Array<{ date: string; from: number; to: number }> = [];
  let last = -2;
  for (const s of slots(mask)) {
    if (s === last + 1 && s % SLOTS_PER_DAY !== 0) out.at(-1)!.to += 30;
    else out.push({ date: isoDay(today + Math.floor(s / SLOTS_PER_DAY)), from: minuteOf(s), to: minuteOf(s) + 30 });
    last = s;
  }
  return out;
}
