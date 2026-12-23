/** What time does for the Operator (tickets 05 and 21), and changing the numbers Rally runs on (ticket 20). */
import { ulid } from "ulid";
import { afterEach, describe, expect, it } from "vitest";
import { TUESDAY, harness } from "./harness.js";
import { desk, said } from "./ops.setup.js";

const h = await harness(), d = desk(h);
afterEach(() => h.setTime(TUESDAY));

describe("a dispute nobody ruled on", () => {
  it("is voided after two weeks, counted from the last score, and once", async () => {
    const t = await d.town("Ana", "Ben"), id = await d.dispute(t, t.people[0], t.people[1]);
    h.setTime("2027-01-05T14:59:00Z"); await h.runJob("dispute_default", t.marketId);
    expect((await d.row("match", id)).state).toBe("disputed");
    h.setTime("2027-01-05T15:00:00Z"); await h.runJob("dispute_default", t.marketId); await h.runJob("dispute_default", t.marketId);
    expect(await d.row("match", id)).toMatchObject({ state: "confirmed", resolution: "voided", rating_weight: 0 });
    expect(await h.sql`select 1 from ruling where match_id = ${id}`).toHaveLength(1);
    expect(await d.minutes(t)).toEqual([]);
  });
});

describe("a dispute ruled on while the clock is voiding old ones", () => {
  it("keeps the ruling, and isn't a failed job", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.dispute(t, ana, ben);
    h.setTime("2027-01-06T15:00:00Z");
    let job!: Promise<number>;
    await h.sql.begin(async (sql) => {
      await sql`select 1 from player where id in (${ana.id}, ${ben.id}) order by id for update`;
      await sql`update match set state = 'confirmed', resolution = 'ruled' where id = ${id}`;
      job = h.runJob("dispute_default", t.marketId);
      while (!(await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length);
    });
    expect(await job).toBe(0);
    expect((await d.row("match", id)).resolution).toBe("ruled");
  });
});

describe("the morning message", () => {
  it("says what is waiting, once a day, and nothing when nothing is", async () => {
    const t = await d.town("Ana", "Ben"), u = await d.town("Cam"), mine = async (m: string) => (await h.sql`select params, link from notification_delivery where template = 'op_digest' and market_id = ${m} order by id`);
    await d.dispute(t, t.people[0], t.people[1]); await t.people[0].post("/v1/feedback", { category: "other", screen: "/" });
    await h.runJob("op_digest", t.marketId); await h.runJob("op_digest", t.marketId); await h.runJob("op_digest", u.marketId);
    expect(await mine(t.marketId)).toEqual([{ params: { count: 2, list: "Score disputes: 1. Something's off: 1." }, link: "/operator" }]);
    expect(await mine(u.marketId)).toEqual([]);
  });
});

describe("housekeeping", () => {
  it("throws away old machinery, keeps what happened, and is safe to run twice", async () => {
    const t = await d.town("Ana"), [ana] = t.people, ago = (days: number) => new Date(Date.parse(TUESDAY) - days * 86_400_000), at = (x: Date) => x.toISOString();
    const both = async (table: string, days: number, row: (n: string, at: Date) => object) => { for (const [n, x] of [["old", days + 1], ["new", days - 1]] as const) await h.sql`insert into ${h.sql(table)} ${h.sql(row(n, ago(x)) as Record<string, never>)}`; };
    await both("job_run", 30, (n, x) => ({ id: `run-${n}`, job: "tidy", market_id: t.marketId, as_of: x, finished_at: x, changed: 0 }));
    await both("client_error", 30, (n, x) => ({ id: `err-${n}`, message: n, build: "b", screen: "/", at: x }));
    await both("rate_bucket", 7, (n, x) => ({ owner: `own-${n}`, bucket: "tidy", tokens: 0, at: x }));
    await ana.post("/v1/feedback", { category: "other", screen: "/" }, "tidy-old-key"); await ana.post("/v1/feedback", { category: "other", screen: "/" }, "tidy-new-key");
    await h.sql`update idempotency set at = case when key like '%old%' then ${at(ago(46))}::timestamptz else ${at(ago(44))}::timestamptz end where key like '%tidy-%'`;
    const kept = async () => (await h.sql`select (select count(*)::int from domain_event) as events, (select count(*)::int from audit_event) as audits`)[0]!, before = await kept();
    await h.runJob("housekeeping", t.marketId); await h.runJob("housekeeping", t.marketId);
    expect((await h.sql`select id from job_run where job = 'tidy'`).map((r) => r.id)).toEqual(["run-new"]);
    expect((await h.sql`select id from client_error where id like 'err-%'`).map((r) => r.id)).toEqual(["err-new"]);
    expect((await h.sql`select owner from rate_bucket where bucket = 'tidy'`).map((r) => r.owner)).toEqual(["own-new"]);
    expect(await h.sql`select 1 from idempotency where key like '%tidy-%'`).toHaveLength(1);
    expect(await kept()).toEqual(before);
  });
  it("makes room for next month's events before next month, even when some are already there", async () => {
    const t = await d.town("Ana"), put = () => h.sql`insert into domain_event ${h.sql({ id: ulid(), at: h.now, type: "joined", market_id: t.marketId, req_id: "r", policy_version: 1, props: h.sql.json({}) as never })} returning tableoid::regclass::text as part`;
    h.setTime("2027-08-05T15:00:00Z"); await put();
    h.setTime("2027-06-20T15:00:00Z"); await h.runJob("housekeeping", t.marketId);
    h.setTime("2027-07-01T15:00:00Z");
    expect(await put()).toEqual([{ part: "domain_event_2027_07" }]);
    h.setTime("2027-08-01T15:00:00Z");
    expect(await put()).toEqual([{ part: "domain_event_rest" }]);
  });
});

describe("the numbers Rally runs on", () => {
  /** Servers keep a policy for up to fifteen seconds. */
  const later = (s = 20) => h.setTime(new Date(h.now.getTime() + s * 1000).toISOString());
  it("change what happens without a release, are stamped on every answer, and can be put back", async () => {
    const t = await d.town("Ana"), [ana] = t.people, give = () => ana.post("/v1/feedback", { category: "other", screen: "/" }), now = (await t.op.get("/v1/operator/policy")).body.version as number;
    const { body } = await t.op.does("policy", { basedOn: now, doc: { budgets: { feedback: { capacity: 1, perHour: 0 } } } });
    expect(body.version).toBe(now + 1);
    later();
    const first = await give(); expect([said(first), first.headers.get("x-rally-policy")]).toEqual(["ok", String(now + 1)]);
    expect(said(await give())).toBe("too_often");
    expect((await t.op.get("/v1/operator/policy")).body).toMatchObject({ version: now + 1, live: { budgets: { feedback: { capacity: 1 } }, disputeDays: 14 }, versions: [{ state: "now", by: "you" }, { state: "before" }] });
    expect((await t.op.does("policy/rollback", { basedOn: now + 1, to: now })).body.version).toBe(now + 2);
    later();
    expect(said(await (await h.player("Dee", { marketId: t.marketId })).post("/v1/feedback", { category: "other", screen: "/" }))).toBe("ok");
    expect((await h.events("policy_published")).map((e) => e.props)).toEqual([{ version: now + 1, rollback_of: null }, { version: now + 2, rollback_of: now }]);
    const [a, b] = await h.sql`select doc from policy where version in (${now}, ${now + 2})`; expect(a!.doc).toEqual(b!.doc);
  });
  it("can wait for a day, and give way to anything published after them", async () => {
    const t = await d.town("Ana"), now = async () => (await t.op.get("/v1/operator/policy")).body;
    later(100);
    const { version } = await now();
    await t.op.does("policy", { basedOn: version, doc: { disputeDays: 7 }, from: "2026-12-23T15:00:00Z" });
    later(); expect(await now()).toMatchObject({ version, live: { disputeDays: 14 } });
    expect((await now()).versions[0]).toMatchObject({ version: version + 1, state: "later", from: "tomorrow, 10 am" });
    await t.op.does("policy", { basedOn: version + 1, doc: { disputeDays: 10 } });
    h.setTime("2026-12-24T15:00:00Z"); expect(await now()).toMatchObject({ version: version + 2, live: { disputeDays: 10 } });
    expect((await t.op.get("/v1/operator/today")).headers.get("x-rally-policy")).toBe(String(version + 2));
  });
  it("say the date when it is further off than a couple of weeks", async () => {
    const t = await d.town("Ana"), latest = async () => (await t.op.get("/v1/operator/policy")).body.versions[0], { version } = await latest();
    await t.op.does("policy", { basedOn: version, doc: {}, from: "2027-03-01T15:00:00Z" });
    expect((await latest()).from).toBe("Mar 1, 2027, 10 am");
  });
  it("aren't changed by someone who hasn't seen the last change, or by a Player", async () => {
    const t = await d.town("Ana"), { versions } = (await t.op.get("/v1/operator/policy")).body, latest = versions[0].version;
    expect(said(await t.op.does("policy", { basedOn: latest - 1, doc: {} }))).toBe("policy_changed");
    expect(said(await t.op.does("policy/rollback", { basedOn: latest, to: 9999 }))).toBe("not_found");
    expect(said(await t.people[0].post("/v1/operator/policy", { basedOn: latest, doc: {}, openedAt: TUESDAY }))).toBe("not_operator");
  });
  it.each([
    [{ dispute_days: 7 }, "dispute_days", "isn't a setting"],
    [{ budgets: { feedback: { capacty: 1 } } }, "budgets.feedback.capacty", "isn't a setting"],
    [{ disputeDays: "7" }, "disputeDays", "has to be a number, 0 or more"],
    [{ disputeDays: 1.5 }, "disputeDays", "has to be a whole number from 1 to 3650"],
    [{ matchMinutes: 20 }, "matchMinutes", "has to be a whole number from 30 to 240"],
    [{ commitment: { ladder: [] } }, "commitment.ladder", "has to be a list with something in it"],
    [{ commitment: { ladder: [{}] } }, "commitment.ladder.0.underHours", "is missing"],
    [{ budgets: 3 }, "budgets", "has to be a group of settings"],
    [{ firstOfferHours: 1.5 }, "firstOfferHours", "has to be a whole number from 1 to 8760"],
    [{ offerHours: 0 }, "offerHours", "has to be a whole number from 1 to 8760"],
    [{ reportHours: 1e300 }, "reportHours", "has to be a whole number from 1 to 8760"],
    [{ commitment: { mark: { earnAt: 80 } } }, "commitment.mark.earnAt", "has to be from 0 to 1"],
    [{ commitment: { prior: { kept: 0, missed: 0 } } }, "commitment.prior.kept", "has to be more than 0"],
    [{ commitment: { ladder: [{ underHours: 12, miss: 0.5 }, { underHours: 1, miss: 0.75 }] } }, "commitment.ladder", "has to go from the least notice to the most"],
    [{ quietToMinute: 1290 }, "quietToMinute", "has to be before quietFromMinute, or messages never go out"],
    [{ confirmByMinute: 900 }, "confirmReminderMinute", "has to be before confirmByMinute, or nobody is reminded"],
    [{ constructor: {} }, "constructor", "isn't a setting"],
  ])("are refused when they make no sense, saying where: %j", async (doc, at, is) => {
    const t = await d.town("Ana"), { versions } = (await t.op.get("/v1/operator/policy")).body, r = await t.op.does("policy", { basedOn: versions[0].version, doc });
    expect(said(r)).toBe("bad_input");
    expect(r.body.error.detail).toContainEqual({ at, is });
  });
});
