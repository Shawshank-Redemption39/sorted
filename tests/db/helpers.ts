// Test helpers: a fresh local database with every migration and the starter
// catalog, and a way to run queries as a particular person.
// Needs the local Postgres from `pnpm db:local` (port 54329).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ROOT } from "../../scripts/catalog.ts";

const PORT = Number(process.env.SORTED_PG_PORT ?? 54329);
const base = { host: "localhost", port: PORT, user: "postgres" };

export async function freshDatabase(name: string): Promise<pg.Client> {
  const admin = new pg.Client({ ...base, database: "postgres" });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();

  const db = new pg.Client({ ...base, database: name });
  await db.connect();
  await db.query(readFileSync(join(ROOT, "tests/db/supabase-shim.sql"), "utf8"));
  const dir = join(ROOT, "supabase/migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.query(readFileSync(join(dir, f), "utf8"));
  }
  await db.query(readFileSync(join(ROOT, "supabase/seed.sql"), "utf8"));
  return db;
}

export type Who = { kind: "user"; uid: string } | { kind: "service" } | { kind: "anon" };

export const newPhone = (): Who => ({ kind: "user", uid: randomUUID() });
export const service: Who = { kind: "service" };
export const anon: Who = { kind: "anon" };

/** Run one query as a person, inside its own transaction, the way Supabase would. */
export async function as<T extends pg.QueryResultRow = any>(db: pg.Client, who: Who, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.query("begin");
  try {
    if (who.kind === "user") {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: who.uid, role: "authenticated" })]);
    } else if (who.kind === "service") {
      await db.query("set local role service_role");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    } else {
      await db.query("set local role anon");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })]);
    }
    const res = await db.query<T>(sql, params);
    await db.query("commit");
    return res.rows;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

/** Expect a query to be refused with an error. */
export async function refused(db: pg.Client, who: Who, sql: string, params: unknown[] = []): Promise<string> {
  try {
    await as(db, who, sql, params);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error(`Expected this to be refused, but it worked: ${sql}`);
}
