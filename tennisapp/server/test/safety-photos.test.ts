/** Photos (ticket 18): small, only the picture, and only for people who are about to meet. */
import { describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { harness, type Person } from "./harness.js";

const h = await harness();
await h.market();

/** Real 24 by 32 pictures: a progressive JPEG, a lossy WebP and a lossless one. */
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wgARCAAgABgDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAWAQEBAQAAAAAAAAAAAAAAAAAABgj/2gAMAwEAAhADEAAAAZzC6pAAAAAH/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABBQJP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAwEBPwFP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAgEBPwFP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQAGPwJP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPyFP/9oADAMBAAIAAwAAABD/AP8A/wD/AP8A/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAwEBPxBP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAgEBPxBP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPxBP/9k=", "base64");
const WEBP = Buffer.from("UklGRkwAAABXRUJQVlA4IEAAAABQAwCdASoYACAAPpFCnEolo6KhqAgAsBIJZQDGqoAAQFEcAAD+7qY//sWctgXj//ucD/ucD/ucD+NspCdnCgAA", "base64");
const LOSSLESS = Buffer.from("UklGRhwAAABXRUJQVlA4TA8AAAAvF8AHAAcQ/Y/+ByKi/wEA", "base64");
const SECRET = "GPS 40.7812N 73.9665W iPhone of Ada";
const segment = (marker: number, text: string) => { const b = Buffer.alloc(4 + text.length); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(2 + text.length, 2); b.write(text, 4, "latin1"); return b; };
const chunk = (kind: string, data: Buffer) => { const b = Buffer.alloc(8); b.write(kind, "latin1"); b.writeUInt32LE(data.length, 4); return Buffer.concat([b, data, Buffer.alloc(data.length % 2)]); };
const riff = (...chunks: Buffer[]) => { const body = Buffer.concat([Buffer.from("WEBP"), ...chunks]), b = Buffer.alloc(8); b.write("RIFF"); b.writeUInt32LE(body.length, 4); return Buffer.concat([b, body]); };
const scanAt = JPEG.indexOf(Buffer.of(0xff, 0xda));

const add = (p: Person, bytes: Uint8Array, type = "image/jpeg") => p.upload("/v1/me/photo", bytes, type);
const own = async (p: Person) => (await p.get(`/v1/photos/${p.id}`)) as { status: number; body: Uint8Array; headers: Headers };

describe("adding a photo", () => {
  it("keeps a small JPEG or WebP, and the newest one wins", async () => {
    const ada = await h.player("Ada");
    expect((await ada.get("/v1/me")).body.hasPhoto).toBe(false);
    for (const [bytes, type] of [[JPEG, "image/jpeg"], [WEBP, "image/webp"], [LOSSLESS, "image/webp"]] as const) {
      expect((await add(ada, bytes, "application/octet-stream")).status).toBe(200);
      const r = await own(ada);
      expect([r.status, r.headers.get("content-type"), r.headers.get("cache-control"), r.headers.get("x-content-type-options")]).toEqual([200, type, "private, max-age=300", "nosniff"]);
    }
    expect(Buffer.from((await own(ada)).body).equals(LOSSLESS)).toBe(true);
    expect((await ada.get("/v1/me")).body.hasPhoto).toBe(true);
  });
  it("throws away where and when a JPEG was taken, wherever it is hidden, and leaves the picture alone", async () => {
    const ada = await h.player("Ada");
    const second = Buffer.concat([JPEG.subarray(0, 2), segment(0xe1, SECRET), JPEG.subarray(2)]);
    const crafted = Buffer.concat([
      JPEG.subarray(0, 2), segment(0xe1, `Exif\0\0${SECRET}`), segment(0xe1, `http://ns.adobe.com/xap/1.0/\0${SECRET}`), segment(0xed, SECRET), segment(0xfe, SECRET), segment(0xee, SECRET),
      JPEG.subarray(2, scanAt), segment(0xe1, SECRET), JPEG.subarray(scanAt), second,
    ]);
    expect(crafted.toString("latin1").split(SECRET).length - 1).toBe(7);
    expect((await add(ada, crafted)).status).toBe(200);
    const kept = Buffer.from((await own(ada)).body);
    expect(kept.toString("latin1")).not.toContain("GPS");
    // Exactly the clean file without its 18-byte JFIF label.
    expect(kept.equals(Buffer.concat([JPEG.subarray(0, 2), JPEG.subarray(20)]))).toBe(true);
  });
  it("does the same for WebP", async () => {
    const ada = await h.player("Ada");
    const canvas = Buffer.from([0x0c | 0x20, 0, 0, 0, 23, 0, 0, 31, 0, 0]);
    const crafted = riff(chunk("VP8X", canvas), chunk("ICCP", Buffer.from(SECRET)), WEBP.subarray(12), chunk("EXIF", Buffer.from(SECRET)), chunk("XMP ", Buffer.from(SECRET)));
    expect((await add(ada, Buffer.concat([crafted, Buffer.from(SECRET)]), "image/webp")).status).toBe(200);
    expect(Buffer.from((await own(ada)).body).equals(WEBP)).toBe(true);
  });
  it("refuses anything too big, too wide, cut short, moving, or not a photo", async () => {
    const ada = await h.player("Ada");
    const wide = Buffer.from(JPEG), frame = JPEG.indexOf(Buffer.of(0xff, 0xc2));
    wide.writeUInt16BE(641, frame + 7);
    const wideWebp = Buffer.from(WEBP); wideWebp.writeUInt16LE(641, 26);
    const refused: Array<[string, Uint8Array]> = [
      ["too_big", Buffer.concat([JPEG, Buffer.alloc(51_200)])], ["too_wide", wide], ["too_wide", wideWebp],
      ["not_a_photo", JPEG.subarray(0, JPEG.length - 2)], ["not_a_photo", JPEG.subarray(0, 3)], ["not_a_photo", WEBP.subarray(0, 40)], ["not_a_photo", WEBP.subarray(0, 12)],
      ["not_a_photo", riff(chunk("VP8X", Buffer.from([2, 0, 0, 0, 23, 0, 0, 31, 0, 0])), chunk("ANIM", Buffer.alloc(6)), WEBP.subarray(12))],
      ["not_a_photo", Buffer.from("<svg onload=alert(1)>")], ["not_a_photo", Buffer.from("GIF89a")], ["not_a_photo", Buffer.of(0xff, 0xd8, 0xff, 0xd9)],
    ];
    for (const [why, bytes] of refused) {
      const r = await add(ada, bytes);
      expect([r.status, r.body.error?.code, r.body.error?.detail], why).toEqual([422, "bad_photo", why]);
    }
    expect((await own(ada)).status).toBe(404);
    expect((await ada.post("/v1/me/photo", { file: "aGVsbG8=" })).body.error.code).toBe("bad_input");
  });
});

describe("seeing someone's photo", () => {
  const match = (a: Person, b: Person, over: object) => h.sql`insert into match ${h.sql({ id: ulid(), market_id: "riverside", a_id: a.id, b_id: b.id, facility_id: "riverside-river",
    starts_at: "2026-12-26T15:00:00Z", minutes: 90, source: "talk", state: "scheduled", answer_by: "2026-12-23T15:00:00Z", origin_req_id: "r", created_at: "2026-12-22T15:00:00Z", ...over })}`;
  const offer = (seeker: Person, candidate: Person, over: object = {}) => h.sql`insert into offer ${h.sql({ id: ulid(), market_id: "riverside", seeker_id: seeker.id, candidate_id: candidate.id, facility_id: "riverside-river",
    starts_at: "2026-12-26T15:00:00Z", minutes: 90, score: 80, policy_version: 1, state: "live", answer_by: "2026-12-24T15:00:00Z", created_at: "2026-12-22T15:00:00Z", ...over })}`;
  const pair = async () => {
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    await add(ada, JPEG); await add(bo, JPEG);
    return { ada, bo, sees: async (from: Person, of: Person) => (await from.get(`/v1/photos/${of.id}`)).status };
  };
  it("is for someone you are about to meet or have just met, and for nobody else", async () => {
    const cases: Array<[object, number]> = [
      [{ state: "asked" }, 200], [{ state: "asked", answer_by: "2026-12-22T14:59:00Z" }, 404], [{ state: "scheduled" }, 200],
      [{ state: "confirmed", starts_at: "2026-11-23T15:00:00Z" }, 200], [{ state: "confirmed", starts_at: "2026-11-21T15:00:00Z" }, 404],
      [{ state: "cancelled" }, 404], [{ state: "declined" }, 404], [{ state: "expired" }, 404],
    ];
    for (const [over, status] of cases) {
      const { ada, bo, sees } = await pair();
      expect(await sees(ada, bo)).toBe(404);
      await match(ada, bo, over);
      expect([await sees(ada, bo), await sees(bo, ada)], JSON.stringify(over)).toEqual([status, status]);
    }
  });
  it("comes with an Offer to the person it was made to, and not to the person it is about", async () => {
    const { ada, bo, sees } = await pair();
    await offer(ada, bo);
    expect([await sees(ada, bo), await sees(bo, ada)]).toEqual([200, 404]);
    h.setTime("2026-12-24T15:00:01Z");
    expect(await sees(ada, bo)).toBe(404);
    h.setTime("2026-12-22T15:00:00Z");
  });
  it("stops with a block, and looks the same as no photo at all", async () => {
    const { ada, bo, sees } = await pair();
    await match(ada, bo, {});
    await h.sql`insert into block ${h.sql({ blocker_id: bo.id, blocked_id: ada.id, at: h.now })}`;
    expect([await sees(ada, bo), await sees(bo, ada), await sees(ada, ada)]).toEqual([404, 404, 200]);
    const [hidden, nobody] = [await ada.get(`/v1/photos/${bo.id}`), await ada.get("/v1/photos/nobody")];
    expect(hidden.body.error).toEqual(nobody.body.error);
  });
});
