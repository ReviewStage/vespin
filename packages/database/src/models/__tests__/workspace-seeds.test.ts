import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import { forgetWorkspaceSeed, recordWorkspaceSeed, workspaceSeedOf } from "../workspace-seeds.js";

const FIXTURE_PROVIDER = "fixture-provider";

const BUILT = new Date("2026-12-04T12:00:00Z");
const REBUILT = new Date("2026-12-04T13:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const seedOf = (snapshotId: string, builtAt: Date) => ({
  provider: FIXTURE_PROVIDER,
  baseSnapshotId: "snap_base",
  snapshotId,
  builtAt,
});

it.layer(getTestDB())("a workspace's seed", (it) => {
  it.effect("a rebuilt seed replaces the last, and only the seed it names is forgotten", () =>
    Effect.gen(function* () {
      const workspace = yield* openWorkspace(yield* openAccount);
      const other = yield* openWorkspace(yield* openAccount);

      yield* recordWorkspaceSeed(workspace, seedOf("snap_first", BUILT));
      yield* recordWorkspaceSeed(workspace, seedOf("snap_second", REBUILT));

      assert.deepEqual(
        yield* workspaceSeedOf(workspace, FIXTURE_PROVIDER),
        Option.some(seedOf("snap_second", REBUILT)),
      );
      assert.ok(Option.isNone(yield* workspaceSeedOf(other, FIXTURE_PROVIDER)));

      assert.equal(yield* forgetWorkspaceSeed(workspace, "snap_first"), false);
      assert.equal(yield* forgetWorkspaceSeed(other, "snap_second"), false);
      assert.ok(Option.isSome(yield* workspaceSeedOf(workspace, FIXTURE_PROVIDER)));

      assert.equal(yield* forgetWorkspaceSeed(workspace, "snap_second"), true);
      assert.ok(Option.isNone(yield* workspaceSeedOf(workspace, FIXTURE_PROVIDER)));
    }),
  );

  it.effect("a seed another provider built is not read as the provider's own", () =>
    Effect.gen(function* () {
      const workspace = yield* openWorkspace(yield* openAccount);
      yield* recordWorkspaceSeed(workspace, {
        ...seedOf("snap_foreign", BUILT),
        provider: "other-provider",
      });

      assert.ok(Option.isNone(yield* workspaceSeedOf(workspace, FIXTURE_PROVIDER)));
      assert.equal(
        Option.getOrUndefined(yield* workspaceSeedOf(workspace, "other-provider"))?.snapshotId,
        "snap_foreign",
      );
    }),
  );
});
