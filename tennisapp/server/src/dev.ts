/** `npm run dev` for the API: the same app on port 8787. The web dev server forwards /api here. */
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createApp } from "./app.js";
import { depsFrom } from "./config.js";

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: new Hono().route("/api", createApp(depsFrom(process.env))).fetch, port, hostname: "127.0.0.1" }, () => console.log(`Rally API on http://127.0.0.1:${port}/api/status`));
