/** `npm run dev`: the API and the web app together. Ctrl-C stops both. */
import { spawn } from "node:child_process";
const run = (workspace) => spawn("npm", ["run", "dev", "--workspace", workspace], { stdio: "inherit" });
const both = [run("server"), run("web")];
const stop = () => both.forEach((p) => p.kill("SIGINT"));
process.on("SIGINT", stop);
both.forEach((p) => p.on("exit", (code) => { stop(); process.exitCode ??= code ?? 0; }));
