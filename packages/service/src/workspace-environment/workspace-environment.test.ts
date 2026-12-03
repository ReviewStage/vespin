import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { Effect, Redacted, Result } from "effect";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import {
  deleteWorkspaceVariable,
  listWorkspaceEnvironment,
  putWorkspaceVariable,
  saveWorkspaceVariables,
  workspaceConfigValues,
} from "./workspace-environment.js";

const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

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

      yield* saveWorkspaceVariables(ring, owner, {
        workspaceId,
        secret: false,
        variables: [config],
      });

      const variable = { workspaceId, name: config.name };

      for (const refused of [
        Effect.asVoid(listWorkspaceEnvironment(ring, outsider, workspaceId)),
        Effect.asVoid(putWorkspaceVariable(ring, outsider, variable, Redacted.make("eu-west-1"))),
        Effect.asVoid(
          saveWorkspaceVariables(ring, outsider, {
            workspaceId,
            secret: false,
            variables: [config],
          }),
        ),
        Effect.asVoid(deleteWorkspaceVariable(ring, outsider, variable)),
      ]) {
        assert.deepEqual(yield* Effect.flip(refused), HOSTED_REFUSAL.NOT_FOUND);
      }

      // Note that the live read's configs are read after its wait, so its admission before it does not hold them: the statement reading them does.
      assert.deepEqual(yield* workspaceConfigValues(ring, outsider, workspaceId), []);
      assert.deepEqual(yield* workspaceConfigValues(ring, owner, workspaceId), [config]);

      const listed = yield* listWorkspaceEnvironment(ring, owner, workspaceId);

      assert.deepEqual(
        listed.variables.map(({ name, value }) => ({ name, value })),
        [config],
      );
    }),
  );
});
