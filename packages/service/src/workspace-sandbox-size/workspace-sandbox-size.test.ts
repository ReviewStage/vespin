import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, joinWorkspace, openWorkspace, WORKSPACE_ROLE } from "@repo/database/testing";
import { SandboxRegistry } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect } from "effect";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { chooseSandboxSize, readSandboxSize } from "./workspace-sandbox-size.js";

const signedUp = Effect.gen(function* () {
  const id = `user-${randomUUID()}`;
  yield* Database.use((db) => db.insert(user).values({ id, name: id, email: `${id}@app.test` }));

  return id;
});

it.layer(getTestDB())("a workspace's sandbox size", (it) => {
  it.effect("is chosen by an owner or admin, and refused to a member who is neither", () =>
    Effect.gen(function* () {
      const owner = yield* signedUp;
      const member = yield* signedUp;
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);

      assert.deepEqual(yield* chooseSandboxSize(yield* memberDb(owner), workspaceId, 8), {
        vcpus: 8,
        sizable: true,
      });
      assert.deepEqual(
        yield* Effect.flip(chooseSandboxSize(yield* memberDb(member), workspaceId, 4)),
        HOSTED_REFUSAL.NOT_PERMITTED,
      );
      assert.deepEqual(yield* readSandboxSize(yield* memberDb(member), workspaceId), {
        vcpus: 8,
        sizable: true,
      });
    }).pipe(Effect.provideService(SandboxRegistry, memorySandbox().registry)),
  );

  it.effect("is refused on a provider that places every sandbox at its plan's size", () =>
    Effect.gen(function* () {
      const owner = yield* signedUp;
      const workspaceId = yield* openWorkspace(owner);

      assert.deepEqual(
        yield* Effect.flip(chooseSandboxSize(yield* memberDb(owner), workspaceId, 8)),
        HOSTED_REFUSAL.SANDBOX_SIZE_FIXED,
      );
      assert.equal((yield* readSandboxSize(yield* memberDb(owner), workspaceId)).sizable, false);
    }).pipe(Effect.provideService(SandboxRegistry, memorySandbox({ planSized: true }).registry)),
  );
});
