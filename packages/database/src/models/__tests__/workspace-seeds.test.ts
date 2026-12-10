import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  forgetWorkspaceSeed,
  recordWorkspaceSeed,
  workspaceSeedOf,
  workspaceSeedsIn,
} from "../workspace-seeds.js";

const FIXTURE_PROVIDER = "fixture-provider";

const FIXTURE_HOME = { provider: FIXTURE_PROVIDER, namespace: "" };

const PREVIEW_HOME = { provider: FIXTURE_PROVIDER, namespace: "pv000000-" };

const SECOND_HOME = { provider: "second-provider", namespace: "" };

const BUILT = new Date("2026-12-04T12:00:00Z");
const REBUILT = new Date("2026-12-04T13:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const seedOf = (snapshotId: string, builtAt: Date) => ({
  ...FIXTURE_HOME,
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
        yield* workspaceSeedOf(workspace, FIXTURE_HOME),
        Option.some(seedOf("snap_second", REBUILT)),
      );
      assert.ok(Option.isNone(yield* workspaceSeedOf(other, FIXTURE_HOME)));

      assert.equal(yield* forgetWorkspaceSeed(workspace, "snap_first"), false);
      assert.equal(yield* forgetWorkspaceSeed(other, "snap_second"), false);
      assert.ok(Option.isSome(yield* workspaceSeedOf(workspace, FIXTURE_HOME)));

      assert.equal(yield* forgetWorkspaceSeed(workspace, "snap_second"), true);
      assert.ok(Option.isNone(yield* workspaceSeedOf(workspace, FIXTURE_HOME)));
    }),
  );

  it.effect("a seed another deployment built is not read as this one's own", () =>
    Effect.gen(function* () {
      const workspace = yield* openWorkspace(yield* openAccount);
      yield* recordWorkspaceSeed(workspace, { ...seedOf("snap_foreign", BUILT), ...PREVIEW_HOME });

      assert.ok(Option.isNone(yield* workspaceSeedOf(workspace, FIXTURE_HOME)));
      assert.equal(
        Option.getOrUndefined(yield* workspaceSeedOf(workspace, PREVIEW_HOME))?.snapshotId,
        "snap_foreign",
      );
    }),
  );

  it.effect("each provider keeps its own seed of a workspace, read by that workspace alone", () =>
    Effect.gen(function* () {
      const workspace = yield* openWorkspace(yield* openAccount);
      const other = yield* openWorkspace(yield* openAccount);
      yield* recordWorkspaceSeed(workspace, seedOf("snap_fixture", BUILT));
      yield* recordWorkspaceSeed(workspace, { ...seedOf("snap_second", BUILT), ...SECOND_HOME });
      yield* recordWorkspaceSeed(other, seedOf("snap_other", BUILT));

      const kept = yield* workspaceSeedsIn(workspace, "");

      assert.equal(
        Option.getOrUndefined(yield* workspaceSeedOf(workspace, FIXTURE_HOME))?.snapshotId,
        "snap_fixture",
      );
      assert.deepEqual(kept.map((seed) => seed.snapshotId).sort(), ["snap_fixture", "snap_second"]);
    }),
  );
});
