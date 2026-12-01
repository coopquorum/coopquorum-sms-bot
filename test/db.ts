// A fresh, migrated database for each test file.
//
// With DATABASE_URL set (CI runs a Postgres service), each call gets its own
// schema on that server, dropped on close. Without it, the tests run on
// PGlite: real Postgres compiled to WebAssembly, in this process, so no
// server or Docker is needed locally.
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { type Db, type Queryable, pgDb } from "../src/db.js";

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");

/** The "Up" part of every migration, in order. */
function upMigrations(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS, f), "utf8").split("-- Down Migration")[0]!);
}

async function pgliteDb(): Promise<Db> {
  const lite = new PGlite();
  for (const sql of upMigrations()) await lite.exec(sql);
  const wrap = (q: Pick<PGlite, "query">): Queryable => ({
    query: async (sql, params) => ({ rows: (await q.query(sql, params)).rows as never[] }),
  });
  return {
    ...wrap(lite),
    transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))),
    close: () => lite.close(),
  };
}

export async function testDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url) return pgliteDb();

  const schema = `test_${randomBytes(6).toString("hex")}`;
  const admin = pgDb(url, { max: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.close();
  const inner = pgDb(url, { options: `-c search_path=${schema}` });
  for (const sql of upMigrations()) await inner.query(sql);
  return {
    ...inner,
    async close() {
      await inner.query(`DROP SCHEMA ${schema} CASCADE`);
      await inner.close();
    },
  };
}
