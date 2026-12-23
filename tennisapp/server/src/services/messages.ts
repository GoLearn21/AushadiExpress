/** Sends the rows that `notify` wrote, in batches, through whichever provider each needs. Also how a Player may be reached, and what they agreed to. */
import { localNow } from "@rally/domain/zone";
import { ulid } from "ulid";
import type { Ctx, Market, PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { render, type Template } from "../notify.js";
import type { PushTarget, Sent } from "../providers.js";
import { refuse } from "../refusal.js";
import { whenWords } from "../words.js";

const MINUTE = 60_000, DAY = 86_400_000;
const RETRY_MINUTES = [1, 5, 30];
/** Longer than a function may run, so whoever claimed it is certainly gone. */
const ABANDONED_MINUTES = 5;
/** 50 messages ten at a time finish in 40 seconds even if every provider hangs; a function may run for 60. */
const BATCH = 50, LANES = 10;
const DEVICES = 5;
/** Worse late than never. */
const PERISHABLE: Template[] = ["confirm_please", "running_late", "rain_likely"];
const PERISHED_HOURS = 6;
/** What each of these is about, for as long as it's still true. An ask can end while its message waits for morning. */
const ONLY_WHILE: Partial<Record<Template, string>> = { asked_to_play: "asked", ask_accepted: "scheduled", new_time: "scheduled", new_time_yes: "scheduled", new_time_no: "scheduled", confirm_please: "scheduled" };

type Row = {
  id: string; player_id: string | null; channel: string; template: Template; params: Record<string, string | number>; link: string; urgent: boolean;
  attempts: number; origin_req_id: string; created_at: Date;
  gone: boolean; phone: string | null; email: string | null; texted: boolean; devices: PushTarget[];
};

async function sendMessages(ctx: Ctx, market: Market): Promise<number> {
  const { sql, now } = ctx, { minute } = localNow(now, market.timezone), { quietFromMinute, quietToMinute } = ctx.policy;
  await sql`update notification_delivery n set state = 'skipped' where market_id = ${market.id} and state in ('queued', 'sending') and next_try_at <= ${now}
    and ((template = any(${PERISHABLE}) and created_at < ${new Date(now.getTime() - PERISHED_HOURS * 60 * MINUTE)})
      or exists (select from match m where m.id = substr(n.link, 8) and n.link like '/match/%' and m.state <> ${sql.json(ONLY_WHILE)}::jsonb ->> n.template))`;
  // Claiming moves next_try_at on, so another drain passes over the row, and picks it up if we die holding it.
  const rows = await sql<Row[]>`
    with due as (
      select id from notification_delivery where market_id = ${market.id} and state in ('queued', 'sending') and next_try_at <= ${now}
        and (urgent or player_id is null or ${minute < quietFromMinute && minute >= quietToMinute})
      order by urgent desc, next_try_at, id limit ${BATCH} for update skip locked),
    claimed as (
      update notification_delivery n set state = 'sending', attempts = attempts + 1, next_try_at = ${new Date(now.getTime() + ABANDONED_MINUTES * MINUTE)} from due where n.id = due.id returning n.*)
    select c.id, c.player_id, c.channel, c.template, c.params, c.link, c.urgent, c.attempts, c.origin_req_id, c.created_at,
      p.deleted_at is not null as gone, case when p.sms_ok then p.phone end as phone, p.email,
      exists (select from notification_delivery s where s.player_id = c.player_id and s.channel = 'sms' and s.state = 'sent'
        and s.sent_at > (select max(at) from consent where player_id = c.player_id and kind = 'sms')) as texted,
      (select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', keys)), '[]') from push_subscription where player_id = c.player_id and gone_at is null) as devices
    from claimed c left join player p on p.id = c.player_id order by c.urgent desc, c.created_at, c.id`;
  let sent = 0;
  await Promise.all(Array.from({ length: LANES }, async () => {
    for (let row = rows.shift(); row; row = rows.shift()) if (await sendOne(ctx, row)) sent++;
  }));
  return sent;
}

const NO_WAY = { ok: false, gone: false, retry: false, error: "no way to reach them" } satisfies Sent;

/** Whether it went. Each result is written as soon as it's known: the less unwritten, the less is ever sent twice. */
async function sendOne(ctx: Ctx, row: Row): Promise<boolean> {
  const { now } = ctx;
  let result: Sent = NO_WAY;
  // More tries than we ever schedule means it keeps being claimed and never finished.
  if (row.attempts > RETRY_MINUTES.length + 1) result = { ...NO_WAY, error: "abandoned" };
  else if (!row.gone) try { result = await transmit(ctx, row); }
  // A provider's own error could quote what it was sent.
  catch (e) { result = { ok: false, gone: false, retry: false, error: e instanceof Error ? e.name : "failed" }; }

  await ctx.deps.dbWrite.begin(async (sql) => {
    const tx: Ctx = { ...ctx, sql, reqId: row.origin_req_id }, { channel, template, attempts } = row, about = { playerId: row.player_id };
    const settle = async (to: object) => (await sql`update notification_delivery set ${sql(to as Record<string, never>)} where id = ${row.id} and state = 'sending' and attempts = ${attempts} returning 1`).length > 0;
    if (row.gone) { await settle({ state: "skipped" }); return; }
    if (result.ok) {
      if (await settle({ state: "sent", sent_at: now, provider_id: result.id, error: null })) await emit(tx, "message_sent", { channel, template, lag_ms: now.getTime() - row.created_at.getTime() }, about);
      return;
    }
    // Not if they have changed their number, or left, since we asked.
    if (result.gone && channel === "sms" && (await sql`select 1 from player where id = ${row.player_id} and phone = ${row.phone} for update`).length) await agree(tx, row.player_id!, { kind: "sms", version: CONSENTS.sms.version, agreed: false });
    const { error } = result, wait = result.retry ? RETRY_MINUTES[attempts - 1] : undefined, next = result.retry ? null : otherWay(ctx, row);
    if (wait) await settle({ state: "queued", next_try_at: new Date(now.getTime() + wait * MINUTE), error });
    else if (next) await settle({ state: "queued", channel: next, attempts: 0, next_try_at: now, error });
    else if (await settle({ state: "failed", error })) await emit(tx, "message_failed", { channel, template, attempts }, about);
  });
  return result.ok;
}

/** Push, then text, then email. Only ever down the list, so it ends. */
function otherWay(ctx: Ctx, row: Row): string | null {
  const { sms, email } = ctx.deps.providers;
  if (row.channel === "web_push" && sms && row.phone) return "sms";
  return (row.channel === "web_push" || row.channel === "sms") && email && row.email ? "email" : null;
}

async function transmit(ctx: Ctx, row: Row): Promise<Sent> {
  const { push, sms, email, operator, webUrl } = ctx.deps.providers, { title, body } = render(row.template, row.params);
  const url = webUrl && webUrl + row.link, letter = url ? `${body}\n\n${url}` : body;
  if (row.channel === "operator" && operator) return operator.send(title, letter, row.urgent);
  if (row.channel === "email" && email && row.email) return email.send(row.email, title, letter);
  if (row.channel === "sms" && sms && row.phone) {
    return sms.send(row.phone, `Rally: ${title}${/[.?!]$/.test(title) ? "" : "."} ${body}${url ? ` ${url}` : ""}${row.texted ? "" : "\nReply STOP to opt out."}`);
  }
  if (row.channel === "web_push" && push && row.devices.length) {
    const payload = JSON.stringify({ title, body, link: row.link });
    const results = await Promise.all(row.devices.map((d) => push.send(d, payload, row.urgent)));
    const gone = row.devices.filter((_, i) => { const r = results[i]!; return !r.ok && r.gone; }).map((d) => d.endpoint);
    if (gone.length) await ctx.sql`update push_subscription set gone_at = ${ctx.now} where endpoint = any(${gone})`;
    return results.find((r) => r.ok) ?? results.find((r) => !r.ok && r.retry) ?? results[0]!;
  }
  return NO_WAY;
}

export const messageJobs: Job[] = [{ name: "send_messages", every: "minute", outside: true, run: sendMessages }];

// Ways to reach a Player ---------------------------------------------------------------------------
/** One change at a time, and none for someone who left while this one waited: nothing of theirs may outlive them. */
async function stillHere({ sql, playerId }: PlayerCtx): Promise<{ phone: string | null }> {
  const [me] = await sql<{ phone: string | null }[]>`select phone from player where id = ${playerId} and deleted_at is null for update`;
  return me ?? refuse("not_joined");
}

export async function subscribe(ctx: PlayerCtx, s: PushTarget): Promise<void> {
  const { sql, now, playerId } = ctx;
  await stillHere(ctx);
  const known = await sql`select 1 from push_subscription where endpoint = ${s.endpoint} and player_id = ${playerId} and gone_at is null`;
  // A shared phone belongs to whoever signed in last.
  await sql`insert into push_subscription ${sql({ endpoint: s.endpoint, player_id: playerId, keys: sql.json(s.keys), created_at: now })}
    on conflict (endpoint) do update set player_id = excluded.player_id, keys = excluded.keys, created_at = excluded.created_at, gone_at = null`;
  await sql`update push_subscription set gone_at = ${now} where endpoint in (
    select endpoint from push_subscription where player_id = ${playerId} and gone_at is null order by created_at desc, endpoint = ${s.endpoint} desc offset ${DEVICES})`;
  if (!known.length) await emit(ctx, "push_enabled", {});
}

export async function setPhone(ctx: PlayerCtx, p: { phone: string | null; smsOk: boolean; version: number }): Promise<void> {
  await stillHere(ctx);
  await ctx.sql`update player set phone = ${p.phone}, phone_verified_at = case when phone = ${p.phone} then phone_verified_at end where id = ${ctx.playerId}`;
  await agree(ctx, ctx.playerId, { kind: "sms", version: p.version, agreed: p.smsOk });
}

/** The last 30 days, however each was sent, so nobody depends on a phone buzzing. */
export async function recentMessages(ctx: PlayerCtx) {
  const { timezone } = ctx.market, day = new Intl.DateTimeFormat("en-US", { timeZone: timezone, month: "short", day: "numeric" });
  const rows = await ctx.sql<{ id: string; template: Template; params: Record<string, string | number>; link: string; created_at: Date }[]>`
    select id, template, params, link, created_at from notification_delivery
    where player_id = ${ctx.playerId} and state <> 'skipped' and created_at > ${new Date(ctx.now.getTime() - 30 * DAY)} order by created_at desc, id desc limit 100`;
  const { today } = localNow(ctx.now, timezone);
  return { messages: rows.map((r) => ({
    id: r.id, ...render(r.template, r.params), link: r.link, at: r.created_at.toISOString(),
    when: today - localNow(r.created_at, timezone).today < 7 ? whenWords(r.created_at, ctx.now, timezone) : day.format(r.created_at),
  })) };
}

// What a Player agreed to --------------------------------------------------------------------------
/** What they are shown, once. Change the words, or who listens, and the version must go up: then everyone is asked again. */
export const CONSENTS = {
  terms: { version: 1, words: "I agree to Rally's terms and privacy policy." },
  hosted_listening: { version: 1, words: "Rally is an automated voice, not a person. When you talk, the sound goes to {hosts} to be turned into words. We never keep the sound. You can always type or tap instead." },
  phrase_bank: { version: 1, words: "Keep recordings of what I say, so Rally gets better at understanding people. This is off unless you turn it on." },
  sms: { version: 1, words: "Rally can text this number about your matches. How many depends on how much you play. Message and data rates may apply. Reply STOP to opt out or HELP for help. You can use Rally without texts." },
} as const;
export type ConsentKind = keyof typeof CONSENTS;
export const CONSENT_KINDS = Object.keys(CONSENTS) as [ConsentKind, ...ConsentKind[]];

export async function consent(ctx: PlayerCtx, c: { kind: ConsentKind; version: number; agreed: boolean }): Promise<void> {
  const { phone } = await stillHere(ctx);
  if (c.kind === "sms" && c.agreed && !phone) refuse("bad_input", "add a phone number first");
  // A yes is to someone in particular.
  if (c.kind === "hosted_listening" && c.agreed && !ctx.deps.providers.listeners.length) refuse("unavailable");
  await agree(ctx, ctx.playerId, c);
}

/** Never edits an earlier answer. */
async function agree(ctx: Ctx, playerId: string, c: { kind: ConsentKind; version: number; agreed: boolean }): Promise<void> {
  if (c.version > CONSENTS[c.kind].version) refuse("bad_input", "no such version");
  await ctx.sql`insert into consent ${ctx.sql({ id: ulid(), player_id: playerId, ...c, at: ctx.now })}`;
  if (c.kind === "sms") await ctx.sql`update player set sms_ok = ${c.agreed} where id = ${playerId}`;
  await emit(ctx, "consent_given", c, { playerId });
}

export async function consents(ctx: PlayerCtx) {
  const last = await ctx.sql<{ kind: ConsentKind; version: number; agreed: boolean; at: Date }[]>`
    select distinct on (kind) kind, version, agreed, at from consent where player_id = ${ctx.playerId} order by kind, at desc, id desc`;
  const { listeners } = ctx.deps.providers, hosts = listeners.map((l) => l.name).join(" or ") || "a listening service";
  return { consents: CONSENT_KINDS.map((kind) => {
    const { version, words } = CONSENTS[kind], was = last.find((x) => x.kind === kind);
    return { kind, version, words: words.replace("{hosts}", hosts), agreed: was?.agreed ?? null, at: was?.at.toISOString() ?? null, ask: was?.version !== version && (kind !== "hosted_listening" || listeners.length > 0) };
  }) };
}
