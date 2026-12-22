/** Builds one migrated database to copy from, so every test file starts from the real schema in milliseconds. */
import postgres from "postgres";
import { migrate } from "../src/migrate.js";

const url = process.env.RALLY_TEST_DATABASE_URL;
export const on = (name: string) => { const u = new URL(url!); u.pathname = `/${name}`; return u.toString(); };

export default async function setup({ provide }: { provide(key: "template", value: string): void }) {
  if (!url) throw new Error("RALLY_TEST_DATABASE_URL is required: tests run against a real database");
  const template = `rally_tpl_${process.pid}_${Date.now().toString(36)}`;
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${template}`);
  const sql = postgres(on(template), { max: 1, onnotice: () => {} });
  await migrate(sql);
  await sql.end();
  provide("template", template);
  return async () => {
    for (const { datname } of await admin<{ datname: string }[]>`select datname from pg_database where datname like ${`${template}%`}`) await admin.unsafe(`drop database if exists ${datname} with (force)`);
    await admin.end();
  };
}
declare module "vitest" { export interface ProvidedContext { template: string } }
