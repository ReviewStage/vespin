import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { Clock, Deferred, Effect, Fiber, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { workspaceConfigValues } from "./workspace-config-values.js";
import {
  deleteWorkspaceVariable,
  listWorkspaceEnvironment,
  putWorkspaceVariable,
  saveWorkspaceVariables,
} from "./workspace-environment.js";

const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

const SAVE_WAIT_MS = 250;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("a workspace's environment variables", (it) => {
  it.effect("refuses an account outside the workspace every read and write of them", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const outsider = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const config = { name: "REGION", value: "us-east-1" };

      yield* saveWorkspaceVariables(ring, yield* memberDb(owner), {
        workspaceId,
        secret: false,
        variables: [config],
      });

      const variable = { workspaceId, name: config.name };

      for (const refused of [
        Effect.asVoid(listWorkspaceEnvironment(ring, yield* memberDb(outsider), workspaceId)),
        Effect.asVoid(
          putWorkspaceVariable(
            ring,
            yield* memberDb(outsider),
            variable,
            Redacted.make("eu-west-1"),
          ),
        ),
        Effect.asVoid(
          saveWorkspaceVariables(ring, yield* memberDb(outsider), {
            workspaceId,
            secret: false,
            variables: [config],
          }),
        ),
        Effect.asVoid(deleteWorkspaceVariable(ring, yield* memberDb(outsider), variable)),
      ]) {
        assert.deepEqual(yield* Effect.flip(refused), HOSTED_REFUSAL.NOT_FOUND);
      }

      assert.deepEqual(
        yield* workspaceConfigValues(ring, yield* memberDb(outsider), workspaceId),
        [],
      );
      assert.deepEqual(yield* workspaceConfigValues(ring, yield* memberDb(owner), workspaceId), [
        config,
      ]);

      const listed = yield* listWorkspaceEnvironment(ring, yield* memberDb(owner), workspaceId);

      assert.deepEqual(
        listed.variables.map(({ name, value }) => ({ name, value })),
        [config],
      );
    }),
  );

  it.effect("answers a variable's value and its save time from one save while another lands", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);

      const db = yield* memberDb(owner);

      const save = (value: string) =>
        saveWorkspaceVariables(ring, db, {
          workspaceId,
          secret: false,
          variables: [{ name: "REGION", value }],
        });

      const savedAs = ({ variables }: Effect.Success<ReturnType<typeof save>>) =>
        variables.map(({ value, updatedAt }) => ({ value, updatedAt }));

      const before = savedAs(yield* save("us-east-1"));
      yield* TestClock.adjust("1 minute");

      const clock = yield* Clock.Clock;
      const asked = yield* Deferred.make<void>();

      const saving = yield* Effect.forkChild(
        Effect.andThen(Deferred.await(asked), save("eu-west-1")),
      );

      const clockReadOnceSaveHadItsChance = Effect.gen(function* () {
        yield* Deferred.succeed(asked, undefined);
        yield* Effect.raceFirst(
          Fiber.await(saving),
          Effect.promise(() => setTimeout(SAVE_WAIT_MS)),
        );

        return yield* clock.currentTimeMillis;
      });

      const listed = yield* Effect.provideService(
        listWorkspaceEnvironment(ring, db, workspaceId),
        Clock.Clock,
        { ...clock, currentTimeMillis: clockReadOnceSaveHadItsChance },
      );

      const after = savedAs(yield* Fiber.join(saving));
      assert.notDeepEqual(before, after);
      assert.deepEqual(savedAs(listed), before);
    }),
  );
});
