/** Opening towns and naming the Operator: the two things that happen from the founder's computer, not the app. */
import type { Sql } from "postgres";
import { z } from "zod";

const id = z.string().regex(/^[a-z0-9-]{2,64}$/, "small letters, numbers and dashes only");
const Town = z.strictObject({
  id, name: z.string().min(1).max(60),
  timezone: z.string().refine((t) => { try { new Intl.DateTimeFormat("en-US", { timeZone: t }); return t.includes("/"); } catch { return false; } }, "timezone must be one like America/New_York"),
  /** Made-up players for trying things out. Never shown to the public or counted. */
  synthetic: z.boolean().default(false),
  courts: z.array(z.strictObject({
    id, name: z.string().min(1).max(80), lat: z.number().min(18).max(72), lon: z.number().min(-180).max(-64), lights: z.boolean(),
    meetAt: z.string().min(1).max(80).default("the main gate"), surface: z.enum(["hard", "clay", "grass", "carpet"]).default("hard"), limitMinutes: z.number().int().min(30).max(240).nullable().default(null),
  })).min(1, "a town needs some courts"),
});

/** Makes the database match the file. A court missing from the file closes; matches already there keep it. */
export async function openTowns(sql: Sql, input: unknown): Promise<void> {
  const read = z.array(Town).safeParse(input);
  if (!read.success) throw new Error(z.prettifyError(read.error));
  const towns = read.data;
  if (!towns.length) return;
  await sql.begin(async (tx) => {
    await tx`insert into market ${tx(towns.map(({ courts: _, ...t }) => t))} on conflict (id) do update set name = excluded.name, timezone = excluded.timezone, synthetic = excluded.synthetic`;
    const rows = towns.flatMap((t) => t.courts.map((c) => ({ id: c.id, market_id: t.id, name: c.name, meet_at: c.meetAt, has_lights: c.lights, surface: c.surface, limit_minutes: c.limitMinutes, lat: c.lat, lon: c.lon, active: true })));
    const saved = await tx<{ id: string }[]>`
      insert into facility ${tx(rows)} on conflict (id) do update set name = excluded.name, meet_at = excluded.meet_at, has_lights = excluded.has_lights, surface = excluded.surface,
        limit_minutes = excluded.limit_minutes, lat = excluded.lat, lon = excluded.lon, active = true where facility.market_id = excluded.market_id returning id`;
    const taken = rows.filter((r) => !saved.some((s) => s.id === r.id));
    if (taken.length) throw new Error(`Already used by another town: ${taken.map((r) => r.id).join(", ")}`);
    await tx`update facility set active = false where market_id = any(${towns.map((t) => t.id)}) and not id = any(${rows.map((r) => r.id)})`;
  });
}

/** Answers how many towns were added. They sign in to Rally once first, so there is an account to name. */
export async function makeOperator(sql: Sql, email: string): Promise<number> {
  const [user] = await sql<{ id: string }[]>`select id::text from auth.users where lower(email) = ${email.trim().toLowerCase()}`;
  if (!user) throw new Error("Nobody has signed in with that email yet. Open Rally, sign in once, then run this again.");
  return (await sql`insert into operator (auth_subject, market_id) select ${user.id}, id from market on conflict do nothing`).count;
}
