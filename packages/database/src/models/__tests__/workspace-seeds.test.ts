import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { SANDBOX_PROVIDER } from "../../schemas/agent-session-sandbox.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import { forgetWorkspaceSeed, recordWorkspaceSeed, workspaceSeedOf } from "../workspace-seeds.js";

const BUILT = new Date("2026-12-04T12:00:00Z");
const REBUILT = new Date("2026-12-04T13:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const seedOf = (snapshotId: string, builtAt: Date) => ({
  provider: SANDBOX_PROVIDER.VERCEL,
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
        yield* workspaceSeedOf(workspace),
        Option.some(seedOf("snap_second", REBUILT)),
      );
      assert.ok(Option.isNone(yield* workspaceSeedOf(other)));

      assert.equal(yield* forgetWorkspaceSeed(workspace, "snap_first"), false);
      assert.equal(yield* forgetWorkspaceSeed(other, "snap_second"), false);
      assert.ok(Option.isSome(yield* workspaceSeedOf(workspace)));

      assert.equal(yield* forgetWorkspaceSeed(workspace, "snap_second"), true);
      assert.ok(Option.isNone(yield* workspaceSeedOf(workspace)));
    }),
  );
});
