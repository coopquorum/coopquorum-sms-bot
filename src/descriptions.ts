// The description store (docs/API.md, "/descriptions/:hash"): proposal titles
// and bodies addressed by the sha256 of their canonical JSON. The hash is
// computed over exactly what was sent; nothing is trimmed or rewritten, so it
// matches what the web app computed before sending.
import { createHash } from "node:crypto";
import type { Queryable } from "./db.js";

export interface Description {
  title: string;
  body: string;
}

export const TITLE_MAX = 120;
export const BODY_MAX = 20_000;

const HEX64 = /^[0-9a-f]{64}$/;

export function isDescriptionHash(value: string): boolean {
  return HEX64.test(value);
}

/** Keys sorted, no whitespace: `{"body":…,"title":…}`. */
export function canonicalJson(d: Description): string {
  return JSON.stringify({ body: d.body, title: d.title });
}

export function descriptionHash(d: Description): string {
  return createHash("sha256").update(canonicalJson(d), "utf8").digest("hex");
}

/** Lengths in Unicode code points, as Postgres `char_length` counts them. */
export function lengthsValid(d: Description): boolean {
  const title = [...d.title].length;
  const body = [...d.body].length;
  return title >= 1 && title <= TITLE_MAX && body >= 1 && body <= BODY_MAX;
}

/** Stores a description under its hash. Storing it again is not an error. */
export async function saveDescription(db: Queryable, hash: string, d: Description): Promise<"created" | "exists"> {
  const { rows } = await db.query(
    `INSERT INTO descriptions (hash, title, body) VALUES (decode($1, 'hex'), $2, $3)
     ON CONFLICT (hash) DO NOTHING RETURNING 1`,
    [hash, d.title, d.body],
  );
  return rows.length === 1 ? "created" : "exists";
}

export async function findDescription(db: Queryable, hash: string): Promise<Description | null> {
  const { rows } = await db.query<Description>("SELECT title, body FROM descriptions WHERE hash = decode($1, 'hex')", [
    hash,
  ]);
  return rows[0] ?? null;
}
