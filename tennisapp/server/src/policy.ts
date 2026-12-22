/**
 * Every number the product may want to change without a release. Rows in `policy` hold only what
 * differs from these defaults, are never edited, and are stamped on every response and event.
 */
import { COMMITMENT_POLICY_V1, type CommitmentPolicy } from "@rally/domain/commitment";
import type { Q } from "./db.js";

export const DEFAULTS = {
  matchMinutes: 90,
  /** An ask waits this long, but never past `answerLeadHours` before the match. */
  askHours: 24,
  offerHours: 48,
  answerLeadHours: 3,
  /** Local minute of the evening before by which both must confirm, and when we remind them. */
  confirmByMinute: 20 * 60,
  confirmReminderMinute: 17 * 60,
  autoConfirmDays: 7,
  noShowContestHours: 72,
  disputeDays: 14,
  staleAvailabilityDays: 10,
  firstOfferHours: 24,
  reportHours: 48,
  budgets: {
    asks: { capacity: 12, perHour: 12 / 168 },
    offers: { capacity: 10, perHour: 10 / 168 },
    turns: { capacity: 60, perHour: 240 },
    listening: { capacity: 60, perHour: 120 },
    invites: { capacity: 10, perHour: 10 / 24 },
    reports: { capacity: 5, perHour: 5 / 24 },
    feedback: { capacity: 10, perHour: 10 / 24 },
  },
  display: { maxPhi: 0.3, halfWidth: 0.5, floor: 2, ceiling: 5.5 },
  commitment: COMMITMENT_POLICY_V1 as CommitmentPolicy,
  flags: { hostedListening: true, reschedule: true },
};
export type PolicyDoc = typeof DEFAULTS;
export type Policy = PolicyDoc & { version: number };

type Json = { [k: string]: unknown };
const plain = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
function merge(base: Json, over: Json): Json {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = plain(v) && plain(base[k]) ? merge(base[k] as Json, v) : v;
  return out;
}
export const withDefaults = (version: number, doc: unknown): Policy =>
  ({ ...merge(DEFAULTS as unknown as Json, plain(doc) ? doc : {}), version }) as unknown as Policy;

export async function policyAt(sql: Q, at: Date): Promise<Policy> {
  const [row] = await sql<{ version: number; doc: unknown }[]>`
    select version, doc from policy where effective_from <= ${at} order by effective_from desc, version desc limit 1`;
  return withDefaults(row?.version ?? 0, row?.doc);
}
