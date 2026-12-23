/** Runs .vercel/output on this computer, applying the same routes and headers Vercel does. */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("../.vercel/output/", import.meta.url));
const { routes } = JSON.parse(readFileSync(`${out}config.json`, "utf8"));
const api = createRequire(import.meta.url)(`${out}functions/api.func/index.js`);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".woff2": "font/woff2", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };
const port = Number(process.env.PORT ?? 4173);

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.includes("..")) return void res.writeHead(400).end();
  let at = path;
  const file = (p) => { const f = `${out}static${p === "/" ? "/index.html" : p}`; return existsSync(f) && statSync(f).isFile() ? f : null; };
  for (const r of routes) {
    if (r.handle === "filesystem") { if (file(at)) break; continue; }
    if (!new RegExp(`^${r.src}$`).test(path)) continue;
    for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v);
    if (r.continue) continue;
    if (r.status) return void res.writeHead(r.status).end();
    at = r.dest;
    if (at === "/api") return void api(req, res);
    break;
  }
  const f = file(at);
  if (!f) return void res.writeHead(404).end();
  res.setHeader("content-type", TYPES[extname(f)] ?? "application/octet-stream");
  res.setHeader("content-length", statSync(f).size);
  res.end(req.method === "HEAD" ? undefined : readFileSync(f));
}).listen(port, "127.0.0.1", () => console.log(`Rally on http://127.0.0.1:${port}`));
