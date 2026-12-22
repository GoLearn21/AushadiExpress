/** Applies supabase/migrations in order, each once, each in its own transaction. Same table the Supabase CLI uses. */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";

const DIR = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
export async function migrate(sql: Sql): Promise<string[]> {
  await sql`create schema if not exists supabase_migrations`;
  await sql`create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`;
  const done = new Set((await sql<{ version: string }[]>`select version from supabase_migrations.schema_migrations`).map((r) => r.version));
  const applied = [];
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) {
    const [version, name] = [file.slice(0, file.indexOf("_")), file.slice(file.indexOf("_") + 1, -4)];
    if (done.has(version)) continue;
    const body = readFileSync(DIR + file, "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into supabase_migrations.schema_migrations values (${version}, ${[body]}, ${name})`;
    });
    applied.push(file);
  }
  return applied;
}
