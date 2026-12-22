/** Who a Player is: joining, their own profile, and what others may see of them. */
import { ulid } from "ulid";
import { bandFor, display, seed, type Band, type YearsAway } from "@rally/domain/rating";
import type { PlayerCtx, SignedInCtx } from "../capability.js";
import { emit } from "../events.js";
import { refuse } from "../refusal.js";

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
  const [photo] = await ctx.sql`select 1 from player_photo where player_id = ${p.id}`;
  return {
    firstName: p.first_name, phone: p.phone, smsOk: p.sms_ok, band: p.band, level: display(p, ctx.policy.display),
    market: { id: market.id, name: market.name }, home: { id: p.home_facility_id, name: home?.name ?? "" },
    maxTravelMinutes: p.max_travel_minutes, hasPhoto: photo !== undefined, paused: p.paused_at !== null,
    availabilityStale: p.availability_confirmed_at === null || ctx.now.getTime() - p.availability_confirmed_at.getTime() > ctx.policy.staleAvailabilityDays * 86_400_000,
  };
}
