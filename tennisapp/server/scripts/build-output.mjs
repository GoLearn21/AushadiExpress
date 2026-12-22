/**
 * Writes .vercel/output (Vercel's Build Output API): the web app as static files, the whole API as
 * one bundled function, and the one scheduler. What this writes is exactly what is deployed, and
 * scripts/serve-output.mjs runs it anywhere.
 */
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url)), out = `${root}.vercel/output/`, fn = `${out}functions/api.func/`;
rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync(`${root}web/dist`, `${out}static`, { recursive: true });

await build({
  entryPoints: [`${root}server/src/vercel.ts`], outfile: `${fn}index.js`, bundle: true, platform: "node", target: "node22", format: "cjs",
  sourcemap: "inline", sourcesContent: false, logLevel: "warning", footer: { js: "module.exports = module.exports.default;" },
});
writeFileSync(`${fn}package.json`, '{"type":"commonjs"}');
writeFileSync(`${fn}.vc-config.json`, JSON.stringify({
  runtime: "nodejs22.x", handler: "index.js", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 60,
}, null, 2));

// The page's own inline scripts, by fingerprint, so nothing else can run.
const html = readFileSync(`${root}web/dist/index.html`, "utf8");
const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
const supabase = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : "https://*.supabase.co";
const csp = [
  "default-src 'self'", `script-src 'self' 'wasm-unsafe-eval' blob: ${inline.join(" ")}`.trim(), "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "media-src 'self' blob:", "worker-src 'self' blob:", `connect-src 'self' ${supabase}`,
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");
const fresh = "public, max-age=0, must-revalidate", forever = "public, max-age=31536000, immutable";
writeFileSync(`${out}config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: "/(.*)", continue: true, headers: {
      "content-security-policy": csp, "strict-transport-security": "max-age=63072000; includeSubDomains", "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer", "permissions-policy": "microphone=(self), camera=(), geolocation=()", "x-frame-options": "DENY",
    } },
    { src: "/(assets|ears|voice)/(.*)", continue: true, headers: { "cache-control": forever } },
    { src: "/(sw\\.js|manifest\\.webmanifest|index\\.html)?", continue: true, headers: { "cache-control": fresh } },
    { src: "/api(/.*)?", dest: "/api" },
    { handle: "filesystem" },
    // A missing file must be a 404, never the app's own page.
    { src: "/(assets|ears|voice)/(.*)", status: 404, headers: { "cache-control": "no-store" } },
    { src: "/(.*)", dest: "/index.html" },
  ],
  // Production only. Vercel sends CRON_SECRET as a bearer token.
  crons: [{ path: "/api/v1/clock/tick", schedule: "* * * * *" }],
}, null, 2));
console.log("Wrote .vercel/output");
