/** Who a Player is: joining, their own profile, and what others may see of them. */
import { randomBytes } from "node:crypto";
import { ulid } from "ulid";
import { bandFor, display, seed, type Band, type YearsAway } from "@rally/domain/rating";
import { spend, type Ctx, type PlayerCtx, type PlayerRow, type SignedInCtx } from "../capability.js";
import { emit } from "../events.js";
import { refuse } from "../refusal.js";
import { removedMark } from "./safety.js";

export type Join = {
  marketId: string; homeFacilityId: string; firstName: string; adult: boolean;
  band: Band | null; declaredLevel: number | null; yearsAway: YearsAway; inviteCode: string | null;
};
export async function join(ctx: SignedInCtx, j: Join): Promise<{ playerId: string }> {
  if (!j.adult) refuse("adults_only");
  const { subject, provider, email } = ctx.identity;
  const [home] = await ctx.sql`select 1 from facility where id = ${j.homeFacilityId} and market_id = ${j.marketId} and active`;
  if (!home) refuse("not_found");
  const band = j.band ?? bandFor(j.declaredLevel ?? 3);
  const start = seed(band, j.yearsAway, j.declaredLevel);
  const [inviter] = j.inviteCode ? await ctx.sql<{ player_id: string }[]>`select player_id from invite where code = ${j.inviteCode}` : [];
  const id = ulid();
  // Someone who left and came straight back keeps the sign-in we were about to delete. Once it is deleted their
  // token still works for a while, but an account opened with it could never be signed in to again.
  await ctx.sql`delete from auth_removal where subject = ${subject}`;
  if ((await ctx.sql`select 1 from auth_removal where subject = ${removedMark(subject)}`).length) refuse("signed_out");
  const made = await ctx.sql`insert into player ${ctx.sql({
    id, auth_provider: provider, auth_subject: subject, email, market_id: j.marketId, home_facility_id: j.homeFacilityId, first_name: j.firstName,
    adult_at: ctx.now, band, declared_level: j.declaredLevel, years_away: j.yearsAway, ...start, seed_mu: start.mu, invited_by: inviter?.player_id ?? null, created_at: ctx.now,
  })} on conflict (auth_subject) do nothing returning 1`;
  if (!made.length) refuse("already_joined");
  await emit(ctx, "joined", { band, years_away: j.yearsAway, declared_level: j.declaredLevel, invited: inviter !== undefined }, { playerId: id, marketId: j.marketId });
  return { playerId: id };
}

/** Everything a Player sees about themselves on the profile screen. */
export async function me(ctx: PlayerCtx) {
  const { me: p, market } = ctx;
  const [home] = await ctx.sql<{ name: string }[]>`select name from facility where id = ${p.home_facility_id}`;
  const [photo] = await ctx.sql<{ at: Date }[]>`select created_at as at from player_photo where player_id = ${p.id}`;
  return {
    firstName: p.first_name, phone: p.phone, smsOk: p.sms_ok, band: p.band, level: display(p, ctx.policy.display),
    market: { id: market.id, name: market.name }, home: { id: p.home_facility_id, name: home?.name ?? "" },
    maxTravelMinutes: p.max_travel_minutes, hasPhoto: photo !== undefined,
    // The address changes with the picture, so a phone never shows the old one.
    photo: photo ? `/v1/photos/${p.id}?v=${photo.at.getTime()}` : null, matchesCounted: p.matches_counted, paused: p.paused_at !== null,
    availabilityStale: p.availability_confirmed_at === null || ctx.now.getTime() - p.availability_confirmed_at.getTime() > ctx.policy.staleAvailabilityDays * 86_400_000,
  };
}

export async function update(ctx: PlayerCtx, u: { firstName?: string | undefined; homeFacilityId?: string | undefined; maxTravelMinutes?: number | undefined }) {
  const { sql, me: p } = ctx;
  if (u.homeFacilityId !== undefined) {
    const [home] = await sql`select 1 from facility where id = ${u.homeFacilityId} and market_id = ${ctx.marketId} and active`;
    if (!home) refuse("not_found");
  }
  const next = { first_name: u.firstName ?? p.first_name, home_facility_id: u.homeFacilityId ?? p.home_facility_id, max_travel_minutes: u.maxTravelMinutes ?? p.max_travel_minutes };
  // They may have left on another phone a moment ago; their name must not come back.
  const [row] = await sql<PlayerRow[]>`update player set ${sql(next)} where id = ${p.id} and deleted_at is null returning *`;
  return row ? me({ ...ctx, me: row }) : refuse("not_joined");
}

/** Until a match has counted, a level is only what someone says it is. After that, matches say. */
export async function declareLevel(ctx: PlayerCtx, l: Pick<Join, "band" | "declaredLevel" | "yearsAway">) {
  const band = l.band ?? bandFor(l.declaredLevel ?? 3), start = seed(band, l.yearsAway, l.declaredLevel);
  const next = { band, declared_level: l.declaredLevel, years_away: l.yearsAway, ...start, seed_mu: start.mu };
  const [row] = await ctx.sql<PlayerRow[]>`update player set ${ctx.sql(next)} where id = ${ctx.playerId} and matches_counted = 0 and deleted_at is null returning *`;
  return row ? me({ ...ctx, me: row }) : refuse("level_from_matches");
}

const COUNT_SHOWN_FROM = 12;
/** What someone sees before they are asked for anything: where we are, and roughly how many people play there. */
export async function places(ctx: Ctx) {
  const markets = await ctx.sql<Array<{ id: string; name: string; n: number; facilities: Array<{ id: string; name: string; lights: boolean }> }>>`
    select m.id, m.name, (select count(*)::int from player p where p.market_id = m.id and p.deleted_at is null and p.paused_at is null and not p.synthetic) as n,
      (select json_agg(json_build_object('id', f.id, 'name', f.name, 'lights', f.has_lights) order by f.name) from facility f where f.market_id = m.id and f.active) as facilities
    from market m where not m.synthetic and exists (select from facility f where f.market_id = m.id and f.active) order by m.name, m.id`;
  // Rounded down, so it is never more than the truth.
  return { markets: markets.map(({ n, ...m }) => ({ ...m, players: n < COUNT_SHOWN_FROM ? null : `about ${Math.floor(n / 10) * 10}` })) };
}

export async function invite(ctx: PlayerCtx): Promise<{ code: string; path: string }> {
  await spend(ctx, ctx.playerId, "invites");
  const code = randomBytes(9).toString("base64url");
  await ctx.sql`insert into invite ${ctx.sql({ code, player_id: ctx.playerId, created_at: ctx.now })}`;
  await emit(ctx, "invite_made", {});
  return { code, path: `/i/${code}` };
}
export async function invitedBy(ctx: Ctx, { code }: { code: string }): Promise<{ firstName: string; market: string }> {
  const [row] = await ctx.sql<{ firstName: string; market: string }[]>`
    select p.first_name as "firstName", m.name as market from invite i join player p on p.id = i.player_id join market m on m.id = p.market_id where i.code = ${code} and p.deleted_at is null`;
  return row ?? refuse("not_found");
}
