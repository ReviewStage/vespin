import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Option, Result } from "effect";
import { DEMO_DATABASE_REFUSAL, demoDatabaseUrl } from "./demo-database.js";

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
  assert.equal(
    Option.getOrUndefined(
      Result.getFailure(demoDatabaseUrl("postgresql://luke@localhost/demo?host=db.example.com")),
    ),
    DEMO_DATABASE_REFUSAL.NOT_LOOPBACK,
  );
});
