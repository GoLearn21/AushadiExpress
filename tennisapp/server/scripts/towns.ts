/** `npm run towns` opens or updates the towns in towns.json. `npm run operator` makes a signed-in person the Operator. */
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import postgres from "postgres";
import { makeOperator, openTowns } from "../src/towns.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Run ./scripts/provision.sh first.");
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
try {
  if (process.argv[2] === "operator") {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const added = await makeOperator(sql, await ask.question("Email they sign in to Rally with: ")); ask.close();
    console.log(added ? `Done. They now run ${added} town${added === 1 ? "" : "s"}.` : "They already run every town.");
  } else {
    const towns = JSON.parse(readFileSync(new URL("../../towns.json", import.meta.url), "utf8"));
    await openTowns(sql, towns);
    console.log(towns.length ? `Open: ${towns.map((t: { name: string }) => t.name).join(", ")}` : "towns.json is empty. See docs/runbooks/open-a-town.md.");
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await sql.end(); }
