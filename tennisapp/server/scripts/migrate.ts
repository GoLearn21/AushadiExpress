import postgres from "postgres";
import { migrate } from "../src/migrate.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
const applied = await migrate(sql);
console.log(applied.length ? `Applied ${applied.join(", ")}` : "Database is up to date");
await sql.end();
