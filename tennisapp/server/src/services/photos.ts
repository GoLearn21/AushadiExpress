/**
 * One small face photo per Player, so they know who to look for. A phone writes where and when a
 * picture was taken into the file, so nothing is kept but the picture itself.
 */
import type { PlayerCtx } from "../capability.js";
import { refuse } from "../refusal.js";

const MAX_BYTES = 50 * 1024, MAX_SIDE = 640, SHOWN_DAYS = 30;

export async function addPhoto(ctx: PlayerCtx, { file }: { file: Uint8Array }): Promise<void> {
  if (file.length > MAX_BYTES) refuse("bad_photo", "too_big");
  const row = { player_id: ctx.playerId, bytes: Buffer.from(onlyThePicture(file)), created_at: ctx.now };
  await ctx.sql`insert into player_photo ${ctx.sql(row)} on conflict (player_id) do update set bytes = excluded.bytes, created_at = excluded.created_at`;
}

/** Your own, or someone you're being offered, are asking or being asked by, or have a match with. Anyone else's doesn't exist. */
export async function photoOf(ctx: PlayerCtx, { id }: { id: string }): Promise<Response> {
  const me = ctx.playerId;
  const [photo] = await ctx.sql<{ bytes: Buffer }[]>`
    select bytes from player_photo where player_id = ${id} and (${id} = ${me} or (
      not exists (select from block where (blocker_id, blocked_id) in ((${me}, ${id}), (${id}, ${me})))
      and (exists (select from offer where seeker_id = ${me} and candidate_id = ${id} and state = 'live' and answer_by > ${ctx.now})
        or exists (select from match where (a_id, b_id) in ((${me}, ${id}), (${id}, ${me})) and (
          (state = 'asked' and answer_by > ${ctx.now})
          or (state in ('scheduled', 'awaiting_countersign', 'disputed', 'confirmed') and starts_at > ${new Date(ctx.now.getTime() - SHOWN_DAYS * 86_400_000)}))))))`;
  if (!photo) refuse("not_found");
  return new Response(new Uint8Array(photo.bytes), { headers: {
    "content-type": photo.bytes[0] === 0xff ? "image/jpeg" : "image/webp", "cache-control": "private, max-age=300", "x-content-type-options": "nosniff",
  } });
}

/** The same picture with everything else in the file left out. Refuses anything that isn't a small JPEG or WebP. */
function onlyThePicture(file: Uint8Array): Uint8Array {
  const b = Buffer.from(file.buffer, file.byteOffset, file.length);
  const { bytes, width, height } = (b.subarray(0, 3).equals(Buffer.of(0xff, 0xd8, 0xff)) ? jpeg(b)
    : b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" ? webp(b) : null) ?? refuse("bad_photo", "not_a_photo");
  if (width < 1 || height < 1) refuse("bad_photo", "not_a_photo");
  if (width > MAX_SIDE || height > MAX_SIDE) refuse("bad_photo", "too_wide");
  return bytes;
}
type Picture = { bytes: Buffer; width: number; height: number };

/** Keeps only the segments a decoder needs, up to the end of the first image: phones hide a second one, with its own location, after it. */
function jpeg(b: Buffer): Picture | null {
  const keep = [b.subarray(0, 2)];
  let at = 2, size: { width: number; height: number } | null = null, scans = 0;
  while (at + 4 <= b.length || (at + 2 <= b.length && b[at + 1] === 0xd9)) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd9) return size && scans ? { bytes: Buffer.concat([...keep, b.subarray(at, at + 2)]), ...size } : null;
    const length = b.readUInt16BE(at + 2);
    let end = at + 2 + length;
    if (length < 2 || end > b.length) return null;
    const frame = marker >= 0xc0 && marker <= 0xc2, scan = marker === 0xda;
    if (frame) {
      if (size || length < 8) return null;
      size = { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    }
    if (scan) {
      // The picture's own data runs to the next marker that isn't a stuffed zero or a restart.
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1]! >= 0xd0 && b[end + 1]! <= 0xd7))) end++;
      scans++;
    }
    // Tables, frame, scan; and Adobe's 12 bytes that say how the colours are stored.
    const adobe = marker === 0xee && length === 14 && b.toString("latin1", at + 4, at + 9) === "Adobe";
    if (frame || scan || adobe || marker === 0xdb || marker === 0xc4 || marker === 0xdd) keep.push(b.subarray(at, end));
    else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) return null;
    at = end;
  }
  return null;
}

/** A WebP is a list of chunks. The one with the picture in it is a whole file by itself. */
function webp(b: Buffer): Picture | null {
  const end = Math.min(b.length, 8 + b.readUInt32LE(4));
  for (let at = 12; at + 8 <= end;) {
    const kind = b.toString("latin1", at, at + 4), length = b.readUInt32LE(at + 4), data = b.subarray(at + 8, at + 8 + length);
    if (data.length < length || kind === "ANIM" || kind === "ANMF") return null;
    const size = kind === "VP8 " && length > 10 && data.readUIntBE(3, 3) === 0x9d012a ? { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff }
      : kind === "VP8L" && length > 5 && data[0] === 0x2f ? { width: (data.readUInt32LE(1) & 0x3fff) + 1, height: ((data.readUInt32LE(1) >>> 14) & 0x3fff) + 1 } : null;
    if (size) {
      const head = Buffer.alloc(20), padding = Buffer.alloc(length % 2);
      head.write("RIFF", 0, "latin1"); head.writeUInt32LE(12 + length + padding.length, 4); head.write("WEBP", 8, "latin1"); head.write(kind, 12, "latin1"); head.writeUInt32LE(length, 16);
      return { bytes: Buffer.concat([head, data, padding]), ...size };
    }
    at += 8 + length + (length % 2);
  }
  return null;
}
