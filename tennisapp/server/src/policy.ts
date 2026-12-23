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
  /** Local minutes between which a Player hears only what can't wait. */
  quietFromMinute: 21 * 60,
  quietToMinute: 8 * 60,
  autoConfirmDays: 7,
  noShowContestHours: 72,
  disputeDays: 14,
  staleAvailabilityDays: 10,
  /** Nobody is offered a match sooner than this, or taken to be flexible for one, unless they asked for that time. */
  noticeHours: 24,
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
    /** Errors from every phone together: nobody has to be signed in to send one. */
    oops: { capacity: 120, perHour: 120 },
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

export type Fault = { at: string; is: string };
/** Numbers that would stop asks from being saved, or a clock time that doesn't exist. */
const bounds = (key: string): [number, number] | null => (key === "matchMinutes" ? [30, 240] : /Minute$/.test(key) ? [0, 1439] : /(Minutes|Days)$/.test(key) ? [1, 3650] : null);
/** What is wrong with a document, and where, judged by the shape of the defaults. Nothing may be in it that isn't a setting. */
export function policyFaults(doc: unknown, like: unknown = DEFAULTS, at = "", key = "", whole = false): Fault[] {
  if (Array.isArray(like)) return Array.isArray(doc) && doc.length ? doc.flatMap((x, i) => policyFaults(x, like[0], `${at}.${i}`, key, true)) : [{ at, is: "has to be a list with something in it" }];
  if (plain(like)) {
    if (!plain(doc)) return [{ at, is: "has to be a group of settings" }];
    const path = (k: string) => (at ? `${at}.${k}` : k);
    // Settings left out keep their default, except inside a list, where there is no default to keep.
    const missing = whole ? Object.keys(like).filter((k) => !Object.hasOwn(doc, k)).map((k) => ({ at: path(k), is: "is missing" })) : [];
    return [...missing, ...Object.entries(doc).flatMap(([k, v]) => (Object.hasOwn(like, k) ? policyFaults(v, like[k], path(k), k, whole) : [{ at: path(k), is: "isn't a setting" }]))];
  }
  if (typeof like === "boolean") return typeof doc === "boolean" ? [] : [{ at, is: "has to be true or false" }];
  if (typeof doc !== "number" || !Number.isFinite(doc) || doc < 0) return [{ at, is: "has to be a number, 0 or more" }];
  const b = bounds(key);
  return b && !(Number.isInteger(doc) && doc >= b[0] && doc <= b[1]) ? [{ at, is: `has to be a whole number from ${b[0]} to ${b[1]}` }] : [];
}

/** The newest version whose time has come, so publishing something now also replaces anything still waiting. */
export async function policyAt(sql: Q, at: Date): Promise<Policy> {
  const [row] = await sql<{ version: number; doc: unknown }[]>`
    select version, doc from policy where effective_from <= ${at} order by version desc limit 1`;
  return withDefaults(row?.version ?? 0, row?.doc);
}
