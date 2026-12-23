/** Joining, and everything about yourself. */
import type { Page } from "@playwright/test";
import { expect, test, type Stack } from "./help.js";

const heading = (p: Page, name: string | RegExp) => p.getByRole("heading", { level: 1, name });
const address = () => `new-${process.pid}-${Math.random().toString(36).slice(2, 9)}@example.test`;
/** Signs in the way a person does: an address, then the code from the email. */
async function signIn(rally: Stack, page: Page, email = address()) {
  await page.getByLabel("Your email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(heading(page, "Check your email")).toBeFocused();
  const { code } = await rally.control<{ code: string }>("code", { email });
  await page.getByLabel("Six-digit code").fill(code);
  return email;
}
const next = (page: Page) => page.getByRole("button", { name: "Next" }).click();

test.describe("joining", () => {
  test("a stranger sees where Rally is, signs in with a code, answers one question at a time and starts talking", async ({ rally }) => {
    const page = await rally.phone();
    await page.goto("/");
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(page.getByText("Riverside", { exact: true })).toBeVisible();
    const email = await signIn(rally, page);

    await expect(heading(page, "What's your first name?")).toBeFocused();
    await expect(page.getByText("1 of 6")).toBeVisible();
    await page.getByLabel("First name").fill("Nora");
    await next(page);
    await page.getByRole("radio", { name: /Oak Hill Park/ }).check();
    await next(page);
    await page.getByRole("radio", { name: /^Steady/ }).check();
    await next(page);
    await page.getByRole("radio", { name: "Two to five years" }).check();
    await next(page);
    await page.getByRole("checkbox", { name: /18 or over/ }).check();
    await page.getByRole("checkbox", { name: /terms and privacy policy/ }).check();
    await page.getByRole("button", { name: "Join Rally" }).click();

    await expect(heading(page, "When can you usually play?")).toBeFocused();
    await expect(page.getByRole("checkbox", { name: /Saturday morning/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Friday evening/ })).not.toBeChecked();
    await page.getByRole("checkbox", { name: /Friday evening/ }).check();
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("button", { name: "Talk to Rally" })).toBeVisible();

    const [me] = await rally.sql("select id, first_name, home_facility_id, band, years_away, adult_at from player where email = $1", email);
    expect(me).toMatchObject({ first_name: "Nora", home_facility_id: "riverside-oak", band: "steady", years_away: "two_to_five", adult_at: expect.any(String) });
    expect(await rally.sql("select kind, version, agreed from consent where player_id = $1", me.id)).toEqual([{ kind: "terms", version: 1, agreed: true }]);
    expect((await rally.sql("select weekday from availability where player_id = $1 order by weekday", me.id)).map((r) => r.weekday)).toEqual([0, 5, 6]);
  });

  test("leaving halfway and coming back picks up at the same question with the answers still there", async ({ rally }) => {
    const page = await rally.phone();
    await page.goto("/welcome");
    await signIn(rally, page);
    await page.getByLabel("First name").fill("Omar");
    await next(page);
    await page.getByRole("radio", { name: /Riverside Courts/ }).check();
    await next(page);
    await expect(heading(page, "How do you play?")).toBeVisible();
    await page.goto("/");
    await expect(heading(page, "How do you play?")).toBeVisible();
    await page.getByRole("link", { name: "Back" }).click();
    await expect(page.getByRole("radio", { name: /Riverside Courts/ })).toBeChecked();
    await page.getByRole("link", { name: "Back" }).click();
    await expect(page.getByLabel("First name")).toHaveValue("Omar");
  });

  test("a question left empty says what is missing, and nobody joins without saying they're an adult", async ({ rally }) => {
    const page = await rally.phone();
    await page.goto("/welcome");
    const email = await signIn(rally, page);
    await page.getByLabel("First name").fill("call 555 0100");
    await next(page);
    await expect(page.getByRole("alert")).toHaveText("Just your first name, in letters.");
    await page.getByLabel("First name").fill("Pia");
    await next(page);
    await page.getByRole("radio", { name: /Oak Hill/ }).check();
    await next(page);
    await next(page);
    await expect(page.getByRole("alert")).toHaveText("Pick the one that sounds most like you.");
    await page.getByRole("radio", { name: "I know my NTRP or UTR" }).check();
    await page.getByLabel("Your NTRP").selectOption("4.0");
    await next(page);
    await page.getByRole("radio", { name: "I play now" }).check();
    await next(page);
    await page.getByRole("button", { name: "Join Rally" }).click();
    await expect(page.getByRole("alert")).toHaveText("Rally is for people 18 and over. Tick the first box if that's you.");
    await page.getByRole("checkbox", { name: /18 or over/ }).check();
    await page.getByRole("button", { name: "Join Rally" }).click();
    await expect(page.getByRole("alert")).toHaveText("Tick the second box to agree to the terms and privacy policy.");
    expect(await rally.sql("select 1 from player where email = $1", email)).toEqual([]);
    await page.getByRole("checkbox", { name: /terms and privacy/ }).check();
    await page.getByRole("button", { name: "Join Rally" }).click();
    await expect(heading(page, "When can you usually play?")).toBeVisible();
    expect(await rally.sql("select declared_level::float8 as level from player where email = $1", email)).toEqual([{ level: 4 }]);
  });

  test("a wrong code says so, a new one can be sent, and the address can be changed", async ({ rally }) => {
    const page = await rally.phone(), email = address();
    await page.goto("/welcome");
    await page.getByLabel("Your email").fill(email);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Six-digit code").fill("000000");
    await expect(page.getByRole("alert")).toHaveText("That code didn't work. Check it, or ask for a new one.");
    // Reading the email can cost the page: the phone may have thrown it away meanwhile.
    await page.reload();
    await expect(page.getByText(email)).toBeVisible();
    await page.getByRole("button", { name: "Send a new code" }).click();
    await expect(page.getByRole("status")).toHaveText("Sent. It can take a minute.");
    await page.getByRole("button", { name: "Use a different email" }).click();
    await expect(page.getByLabel("Your email")).toHaveValue(email);
  });

  test("whoever arrives by an invite sees who sent it, and it is remembered when they join", async ({ rally }) => {
    const ada = await rally.member("Ada"), { path } = await ada.post<{ path: string }>("/v1/invite"), page = await rally.phone();
    await page.goto(path);
    await expect(heading(page, "Ada wants to play tennis with you")).toBeVisible();
    await page.getByRole("link", { name: "Join Ada" }).click();
    const email = await signIn(rally, page);
    await page.getByLabel("First name").fill("Quinn");
    await next(page);
    await page.getByRole("radio", { name: /Oak Hill/ }).check();
    await next(page);
    await page.getByRole("radio", { name: /^Solid/ }).check();
    await next(page);
    await page.getByRole("radio", { name: "I play now" }).check();
    await next(page);
    for (const box of await page.getByRole("checkbox").all()) await box.check();
    await page.getByRole("button", { name: "Join Rally" }).click();
    await expect(heading(page, "When can you usually play?")).toBeVisible();
    expect(await rally.sql("select invited_by from player where email = $1", email)).toEqual([{ invited_by: ada.id }]);
    await page.goto("/i/nothing-here");
    await expect(page.getByText("You're already on Rally")).toBeVisible();
    const other = await rally.phone();
    await other.goto("/i/nothing-here");
    await expect(heading(other, "That invite doesn't work any more")).toBeVisible();
    await expect(other.getByRole("link", { name: "Join Rally anyway" })).toBeVisible();
  });
});

test.describe("when I'm free", () => {
  test("every change is saved, single evenings too, and what one time costs is said", async ({ rally }) => {
    const { page, id } = await rally.member("Ada"), days = async () => (await rally.sql("select weekday from availability where player_id = $1 and strength = 'preferred' order by weekday", id)).map((r) => r.weekday);
    await page.goto("/times");
    await expect(page.getByRole("checkbox", { name: /Saturday morning/ })).toBeChecked();
    expect(await days()).toEqual([]);
    await page.getByRole("checkbox", { name: /Saturday morning/ }).uncheck();
    await expect(page.getByText(/With one time a week, matches come slowly/)).toBeVisible();
    expect(await days()).toEqual([0]);
    await page.getByRole("button", { name: "Pick single evenings" }).click();
    await page.getByRole("checkbox", { name: "Tuesday" }).check();
    await expect.poll(days).toEqual([0, 2]);
    await expect(page.getByRole("checkbox", { name: /Weekday evenings/ })).not.toBeChecked();
    await page.getByRole("checkbox", { name: /Weekday evenings/ }).check();
    await expect(page.getByRole("checkbox", { name: "Thursday" })).toBeChecked();
    await expect.poll(days).toEqual([0, 1, 2, 3, 4]);
    await page.getByRole("switch", { name: /I'm flexible/ }).check();
    await expect.poll(async () => (await rally.sql("select count(*)::int as n from availability where player_id = $1 and strength = 'soft'", id))[0].n).toBe(7);
    await page.reload();
    await expect(page.getByRole("switch", { name: /I'm flexible/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Weekday evenings/ })).toBeChecked();
  });

  test("turning everything off says nobody can be found, and doesn't tick anything back", async ({ rally }) => {
    const { page } = await rally.member("Ada");
    await page.goto("/times");
    await page.getByRole("checkbox", { name: /Saturday morning/ }).uncheck();
    await page.getByRole("checkbox", { name: /Sunday morning/ }).uncheck();
    await expect(page.getByText("Pick at least one time, or I can't find you anyone.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Sunday morning/ })).not.toBeChecked();
  });

  test("a time said out loud can be removed, and ten days on one tap keeps the rest", async ({ rally }) => {
    const { page, post, id } = await rally.member("Ada");
    await post("/v1/times", { on: ["sat_morning", "sun_morning"], flexible: false });
    await rally.sql("insert into availability (id, player_id, on_date, from_minute, to_minute, strength, created_at) values ($1, $2, (now() + interval '4 days')::date, 1140, 1230, 'preferred', now())", `av-${id}`.slice(0, 26), id);
    await rally.sql("update player set availability_confirmed_at = now() - interval '11 days' where id = $1", id);
    await page.goto("/times");
    await page.getByRole("button", { name: "Yes, still free" }).click();
    await expect(page.getByRole("status")).toHaveText("Thanks. I'll keep looking.");
    await expect(page.getByRole("button", { name: "Yes, still free" })).toBeHidden();
    await page.getByRole("button", { name: /^Remove .* 7 pm to 8:30 pm/ }).click();
    await expect(page.getByText("Times you told me")).toBeHidden();
    expect(await rally.sql("select 1 from availability where player_id = $1 and on_date is not null", id)).toEqual([]);
    expect((await rally.sql("select availability_confirmed_at > now() - interval '1 minute' as fresh from player where id = $1", id))[0].fresh).toBe(true);
  });

  test("with no signal the tick goes back to what is saved", async ({ rally }) => {
    const { page, post } = await rally.member("Ada");
    await post("/v1/times", { on: ["sat_morning"], flexible: false });
    await page.goto("/times");
    await expect(page.getByRole("checkbox", { name: /Saturday morning/ })).toBeChecked();
    await page.context().setOffline(true);
    await page.getByRole("checkbox", { name: /Friday evening/ }).click();
    await expect(page.getByRole("status")).toContainText("I can't reach Rally right now");
    await expect(page.getByRole("checkbox", { name: /Friday evening/ })).not.toBeChecked();
    await page.context().setOffline(false);
  });
});

test.describe("while I wait", () => {
  test("says when the next look is and who nearly fits, with no names, and that it was seen", async ({ rally }) => {
    const { page, post, id } = await rally.member("Ada");
    await page.goto("/hold");
    await expect(page.getByRole("link", { name: "Pick my times" })).toBeVisible();
    await post("/v1/times", { on: ["sat_morning"], flexible: false });
    await rally.sql("insert into matcher_pass (id, market_id, as_of, cause, phase, players, pairs, offers, ms, policy_version) values ($1, 'riverside', now(), 'schedule', 'done', 40, 20, 3, 10, 0)", `p-${id}`);
    await rally.sql("insert into hold (player_id, pass_id, pool, near_fits, at) values ($1, $2, 21, $3::text::jsonb, now())", id, `p-${id}`, JSON.stringify([{ level: "A step up from you", when: "Saturday morning", minutes: 12 }]));
    await page.goto("/hold");
    await expect(page.getByText(/, 7:30 am$/)).toBeVisible();
    await expect(page.getByText("About 20 players share your times.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Saturday morning" })).toContainText("About 12 minutes away");
    await expect.poll(async () => (await rally.sql("select props from domain_event where type = 'hold_seen' and player_id = $1", id)).length).toBe(1);
    await rally.sql("update hold set pool = 3, near_fits = '[]' where player_id = $1", id);
    await page.reload();
    await expect(page.getByLabel("Your message")).toHaveValue(/\/i\/[\w-]{12}$/);
    await expect(page.getByText(/3 players|About/)).toBeHidden();
  });

  test("someone whose matching is paused isn't told we're looking", async ({ rally }) => {
    const { page, id } = await rally.member("Ada");
    await rally.sql("update player set paused_at = now() where id = $1", id);
    await page.goto("/hold");
    await expect(heading(page, "Your matching is paused")).toBeVisible();
    await expect(page.getByText("Next look")).toBeHidden();
  });
});

test.describe("me", () => {
  test("a photo is cut square, made small on the phone, and shown", async ({ rally }) => {
    const { page, id } = await rally.member("Ada");
    await page.goto("/me");
    await expect(heading(page, "Ada")).toBeFocused();
    // A big, noisy, tall picture, like a camera's.
    const big = await page.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = 1500; c.height = 2400; const g = c.getContext("2d")!, px = g.createImageData(1500, 2400);
      for (let i = 0; i < px.data.length; i++) px.data[i] = i % 4 === 3 ? 255 : (i * 7919 % 251) * 0.5 + (i / px.data.length) * 120;
      g.putImageData(px, 0, 0);
      const b = await new Promise<Blob>((ok) => c.toBlob((x) => ok(x!), "image/jpeg", 0.9));
      return [...new Uint8Array(await b.arrayBuffer())];
    });
    expect(big.length).toBeGreaterThan(500_000);
    const chosen = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add a photo" }).click();
    await (await chosen).setFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: Buffer.from(big) });
    await page.getByLabel("Move up or down").fill("10");
    await page.getByRole("button", { name: "Use this photo" }).click();
    await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Change photo" })).toBeFocused();
    const shape = await page.getByRole("img", { name: "Your photo" }).evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]);
    expect(shape[0]).toBe(shape[1]); expect(shape[0]).toBeLessThanOrEqual(640); expect(shape[0]).toBeGreaterThanOrEqual(320);
    expect((await rally.sql("select length(bytes)::int as n from player_photo where player_id = $1", id))[0].n).toBeLessThan(50 * 1024);
  });

  test("a file that isn't a picture says so", async ({ rally }) => {
    const { page } = await rally.member("Ada");
    await page.goto("/me");
    await page.locator("input[type=file]").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a picture") });
    await expect(page.getByRole("status")).toHaveText("I can't open that photo. Try another one.");
  });

  test("level is words and a range, and can be put right until a match has counted", async ({ rally }) => {
    const { page, id } = await rally.member("Ada", { band: "steady" });
    await page.goto("/me");
    const card = page.getByRole("article");
    await expect(card).toContainText("Steady"); await expect(card).toContainText("Somewhere from 2.4 to 3.4 NTRP"); await expect(card).toContainText("what you told me");
    await page.getByRole("link", { name: "That's not me" }).click();
    await page.getByRole("radio", { name: /^Sharp/ }).check();
    await page.getByRole("radio", { name: "I play now" }).check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(card).toContainText("Sharp");
    await rally.sql("update player set matches_counted = 2 where id = $1", id);
    await page.reload();
    await expect(card).toContainText("From 2 matches you've played on Rally");
    await expect(page.getByRole("link", { name: "That's not me" })).toBeHidden();
  });

  test("name, home court and distance are changed together", async ({ rally }) => {
    const { page, id } = await rally.member("Ada");
    await page.goto("/me");
    await page.getByRole("link", { name: /Name, home court/ }).click();
    await page.getByLabel("First name").fill("Adele");
    await page.getByLabel("Home court").selectOption("Oak Hill Park");
    await page.getByLabel("How far you'll travel").selectOption("45 minutes");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(heading(page, "Adele")).toBeVisible();
    await expect(page.getByText("Oak Hill Park, up to 45 minutes away")).toBeVisible();
    expect(await rally.sql("select first_name, home_facility_id, max_travel_minutes from player where id = $1", id)).toEqual([{ first_name: "Adele", home_facility_id: "riverside-oak", max_travel_minutes: 45 }]);
  });

  test("signing out goes back to the front door and leaves nothing of theirs on the phone", async ({ rally }) => {
    const { page } = await rally.member("Ada");
    await page.goto("/me");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/welcome$/);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("rally")))).toEqual([]);
    await page.goto("/me");
    await expect(page.getByLabel("Your email")).toBeVisible();
  });
});

test.describe("being told", () => {
  /** The browser's own part, which a test can't have: a push service that hands out an address. */
  const pushService = (page: Page, endpoint: string) => page.addInitScript((endpoint) => {
    let sub: object | null = null;
    const pushManager = {
      getSubscription: async () => sub,
      subscribe: async () => (sub = { toJSON: () => ({ endpoint, keys: { p256dh: "BF94cXgocQy7ZhvMA9SmsJy8FA27UC1po-GZQBllz8T8vnjUYz6TmsqmCV26ATGU3yv5Hfiokf182qdH8KhQWNY", auth: "AAAAAAAAAAAAAAAAAAAAAA" } }), unsubscribe: async () => { sub = null; return true; } }),
    };
    Object.defineProperty(navigator, "serviceWorker", { value: { ready: Promise.resolve({ pushManager }), getRegistration: async () => ({ pushManager }), getRegistrations: async () => [], register: async () => ({}), addEventListener() {} } });
    Object.defineProperty(Notification, "permission", { get: () => (window as any).said ?? "default" });
    Notification.requestPermission = async () => ((window as any).said = (window as any).answer ?? "granted");
  }, endpoint);

  test("nothing is asked until they tap, then this phone is on the list", async ({ rally }) => {
    const { page, id } = await rally.member("Ada"), endpoint = `https://fcm.googleapis.com/fcm/send/${id}`;
    await pushService(page, endpoint);
    await page.goto("/me/notifications");
    await expect(page.getByRole("heading", { name: "Hear it first" })).toBeVisible();
    expect(await page.evaluate(() => (window as any).said)).toBeUndefined();
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByRole("heading", { name: "On for this phone" })).toBeFocused();
    expect(await rally.sql("select endpoint from push_subscription where player_id = $1 and gone_at is null", id)).toEqual([{ endpoint }]);
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByRole("heading", { name: "Hear it first" })).toBeFocused();
  });

  test("a no to the browser's question is explained, with the way back", async ({ rally }) => {
    const { page, id } = await rally.member("Ada");
    await pushService(page, "https://fcm.googleapis.com/fcm/send/x");
    await page.addInitScript(() => { (window as any).answer = "denied"; });
    await page.goto("/me/notifications");
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByRole("heading", { name: "Blocked on this phone" })).toBeFocused();
    await expect(page.getByText("Find Notifications and choose Allow.")).toBeVisible();
    expect(await rally.sql("select 1 from push_subscription where player_id = $1", id)).toEqual([]);
  });

  test("an iPhone is shown how to put Rally on the home screen first", async ({ rally }) => {
    const { page } = await rally.member("Ada");
    await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1" }));
    await page.goto("/me/notifications");
    await expect(page.getByRole("heading", { name: "Put Rally on your home screen" })).toBeVisible();
    await expect(page.getByText("Choose Add to Home Screen, then Add.")).toBeVisible();
  });

  test("a phone number is optional, texts need their own yes, and both can be taken back", async ({ rally }) => {
    const { page, id } = await rally.member("Ada"), row = async () => (await rally.sql("select phone, sms_ok from player where id = $1", id))[0];
    await page.goto("/me/notifications");
    const texts = page.getByRole("checkbox", { name: /Rally can text this number about your matches.*Reply STOP/ });
    await expect(texts).not.toBeChecked();
    await page.getByLabel("Mobile number").fill("555 01");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toHaveText("Check that number. It should be a US one, like (212) 555-0123.");
    await page.getByLabel("Mobile number").fill("212-555-0123");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved. Texts are off.");
    expect(await row()).toEqual({ phone: "+12125550123", sms_ok: false });
    await expect(page.getByLabel("Mobile number")).toHaveValue("(212) 555-0123");
    await texts.check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(row).toEqual({ phone: "+12125550123", sms_ok: true });
    await page.getByRole("button", { name: "Remove my number" }).click();
    await expect.poll(row).toEqual({ phone: null, sms_ok: false });
    expect((await rally.sql("select agreed from consent where player_id = $1 and kind = 'sms' order by at", id)).map((r) => r.agreed)).toEqual([false, true, false]);
  });

  test("messages are listed newest first, and each goes to what it is about", async ({ rally }) => {
    const ada = await rally.member("Ada"), bo = await rally.member("Bo"), { page } = ada;
    await page.goto("/messages");
    await expect(page.getByText("Nothing yet. When someone asks you to play, it shows up here.")).toBeVisible();
    const id = await rally.match(bo, ada, { state: "asked" });
    await rally.sql("insert into notification_delivery (id, market_id, player_id, channel, template, params, link, urgent, state, attempts, next_try_at, origin_req_id, created_at) values ($1, 'riverside', $2, 'email', 'asked_to_play', $3::text::jsonb, $4, false, 'sent', 1, now(), 'e2e', now())",
      `n-${id}`, ada.id, JSON.stringify({ name: "Bo", when: "Saturday, 10 am", court: "Riverside Courts" }), `/match/${id}`);
    await page.reload();
    await page.getByRole("link", { name: /Bo wants to play/ }).click();
    await expect(page).toHaveURL(new RegExp(`/match/${id}$`));
  });
});

test.describe("privacy", () => {
  test("where words are worked out is theirs to choose, and recordings are off until they say so", async ({ rally }) => {
    const { page, id } = await rally.member("Ada"), said = async () => (await rally.sql("select kind, agreed from consent where player_id = $1 order by at, id", id)).map((r) => [r.kind, r.agreed]);
    await page.goto("/me/privacy");
    await expect(page.getByRole("switch", { name: /Help me learn/ })).not.toBeChecked();
    await page.getByRole("radio", { name: /^Online.*the sound goes to Test listener/ }).check();
    await expect.poll(said).toEqual([["hosted_listening", true]]);
    await page.getByRole("radio", { name: /^On this phone/ }).check();
    await page.getByRole("switch", { name: /Help me learn/ }).check();
    await expect.poll(said).toEqual([["hosted_listening", true], ["hosted_listening", false], ["phrase_bank", true]]);
    await page.getByRole("button", { name: "I agree" }).click();
    await expect(heading(page, "Privacy and your data")).toBeFocused();
    await page.reload();
    await expect(page.getByRole("radio", { name: /^On this phone/ })).toBeChecked();
    await expect(page.getByRole("button", { name: "I agree" })).toBeHidden();
  });

  test("my data comes as a file", async ({ rally }) => {
    const { page, email } = await rally.member("Ada");
    await page.goto("/me/privacy");
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download my data" }).click();
    const got = await file, chunks: Buffer[] = [];
    expect(got.suggestedFilename()).toBe("my-rally-data.json");
    for await (const c of await got.createReadStream()) chunks.push(c as Buffer);
    expect(JSON.parse(Buffer.concat(chunks).toString()).you).toMatchObject({ firstName: "Ada", email });
  });

  test("deleting asks first, says what stays, and then they are out", async ({ rally }) => {
    const { page, id } = await rally.member("Ada");
    await page.goto("/me/privacy");
    await page.getByRole("button", { name: "Delete my account" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete your account?" });
    await expect(dialog).toContainText("Former player");
    await dialog.getByRole("button", { name: "Keep my account" }).click();
    expect(await rally.sql("select deleted_at from player where id = $1", id)).toEqual([{ deleted_at: null }]);
    await page.getByRole("button", { name: "Delete my account" }).click();
    await dialog.getByRole("button", { name: "Delete it" }).click();
    await expect(page.getByLabel("Your email")).toBeVisible();
    expect(await rally.sql("select first_name, email from player where id = $1", id)).toEqual([{ first_name: "Former player", email: null }]);
  });

  test("the policy and terms open for anyone, and say they are drafts", async ({ page }) => {
    for (const [path, title] of [["/privacy", "Privacy policy"], ["/terms", "Terms"]] as const) {
      await page.goto(path);
      await expect(heading(page, title)).toBeVisible();
      await expect(page.getByText("A lawyer hasn't reviewed this yet.")).toBeVisible();
    }
  });
});

test.describe("help and inviting", () => {
  test("what's off is picked, never typed, and goes to a person", async ({ rally }) => {
    const { page, id } = await rally.member("Ada");
    await rally.sql("update player set paused_at = now() where id = $1", id);
    await page.goto("/hold");
    await page.getByRole("link", { name: "Tell us something" }).click();
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("alert")).toHaveText("Pick the one that fits best.");
    await page.getByRole("radio", { name: "Something else" }).check();
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Thanks. A person will look at this.")).toBeFocused();
    expect(await rally.sql("select category, screen from feedback where player_id = $1", id)).toEqual([{ category: "other", screen: "/hold" }]);
    await expect(page.getByRole("textbox")).toHaveCount(0);
  });

  test("an invitation is a message they send themselves", async ({ rally }) => {
    const { page } = await rally.member("Ada");
    await page.goto("/me");
    await page.getByRole("link", { name: "Invite a friend" }).click();
    await expect(page.getByLabel("Your message")).toHaveValue(/\/i\/[\w-]{12}$/);
  });
});

test("on the smallest phone with text at twice the size, nothing needs scrolling sideways", async ({ rally }) => {
  const { page, post } = await rally.member("Maximiliana");
  await post("/v1/times", { on: ["sat_morning", "wed_evening"], flexible: true });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
  const over: string[] = [], stranger = await rally.phone();
  await stranger.setViewportSize({ width: 320, height: 568 });
  await stranger.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
  // Not innerWidth: a phone widens that to fit whatever sticks out.
  const measure = async (p: Page, path: string) => {
    await p.goto(path);
    await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
    await p.waitForLoadState("networkidle");
    const wide = await p.evaluate(() => document.documentElement.scrollWidth);
    if (wide > 320) over.push(`${path} is ${wide}`);
  };
  await measure(stranger, "/welcome");
  for (const path of ["/times", "/hold", "/me", "/me/details", "/me/level", "/me/notifications", "/me/privacy", "/messages", "/invite", "/help", "/privacy", "/terms"]) await measure(page, path);
  expect(over).toEqual([]);
});
