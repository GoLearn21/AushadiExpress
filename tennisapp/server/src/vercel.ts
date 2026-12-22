/** The Vercel adapter: the only file that knows it runs there. Bundled by scripts/build-output.mjs. */
import { getRequestListener } from "@hono/node-server";
import { Hono } from "hono";
import { createApp } from "./app.js";
import { depsFrom } from "./config.js";

const app = new Hono().route("/api", createApp(depsFrom(process.env)));
export default getRequestListener(app.fetch);
