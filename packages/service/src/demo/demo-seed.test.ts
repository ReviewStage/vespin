import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Option, Result } from "effect";
import { DEMO_DATABASE_REFUSAL, demoDatabaseUrl } from "./demo-database.js";

/**
 * The demo seed's guard on where it writes: a Postgres on loopback alone, so
 * a seed never lands in a shared or production database.
 */

it("the seed's database is a Postgres on loopback, and nothing else", () => {
  assert.equal(
    Result.getOrUndefined(demoDatabaseUrl("postgresql://luke@127.0.0.1:54329/demo")),
    "postgresql://luke@127.0.0.1:54329/demo",
  );
  assert.equal(
    Option.getOrUndefined(
      Result.getFailure(demoDatabaseUrl("postgresql://luke@ep-cool-name.neon.tech/neondb")),
    ),
    DEMO_DATABASE_REFUSAL.NOT_LOOPBACK,
  );
  // A `host` parameter overrides the address's host in node-postgres, so it cannot carry the seed elsewhere.
  assert.equal(
    Option.getOrUndefined(
      Result.getFailure(demoDatabaseUrl("postgresql://luke@localhost/demo?host=db.example.com")),
    ),
    DEMO_DATABASE_REFUSAL.NOT_LOOPBACK,
  );
});
