import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_TRANSCRIPTS, type RunnerTranscriptCall } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { forkUnder } from "@repo/database/models/agent-forks";
import type { Agent } from "@repo/database/models/agent-store";
import { beginForkCheckpoint, currentForkCheckpoint } from "@repo/database/models/fork-checkpoints";
import { agentTable } from "@repo/database/schemas/agent";
import { getTestDB, openAccount, openManagerAgent } from "@repo/database/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { RUNNER_TRANSCRIPTS_PATH, runnerTranscriptsApp } from "./runner-transcripts-app.js";

const ORIGIN = "https://app.test";
const LAUNCH = 1;
const { CALL, AGY_PROJECT } = RUNNER_TRANSCRIPTS;

const standing = Effect.gen(function* () {
  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    memoryBlobStore().layer,
  );

  const web = HttpRouter.toWebHandler(
    runnerTranscriptsApp().pipe(HttpRouter.provideRequest(services)),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

  return (agent: Agent, call: RunnerTranscriptCall) =>
    Effect.gen(function* () {
      const bearer = `runner-${agent.id}`;
      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ runnerTokenHash: runnerTokenDigest(bearer), runnerLaunch: LAUNCH })
          .where(eq(agentTable.id, agent.id)),
      );

      return yield* Effect.promise(async () => {
        const response = await web.handler(
          new Request(launchUrl(`${ORIGIN}${RUNNER_TRANSCRIPTS_PATH}`, LAUNCH), {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${bearer}` },
            body: JSON.stringify(call),
          }),
        );

        assert.equal(response.status, 200);

        return response.json();
      });
    });
});

it.layer(getTestDB())("a runner's saved sessions", (it) => {
  it.effect("a session one fork saved is loaded by another, and only a Gemini one is shared", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const stranger = yield* openManagerAgent(yield* openAccount);
      const saving = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));
      const loading = Option.getOrThrow(yield* forkUnder(manager, "thread:b"));
      const ask = yield* standing;
      const entries = [{ type: "base64", data: "c2F2ZWQ=" }];
      const shared = { projectKey: AGY_PROJECT, sessionId: "version" };
      const own = { projectKey: "-workspace-repository", sessionId: "version" };

      for (const key of [shared, own]) yield* ask(saving, { call: CALL.APPEND, key, entries });

      assert.deepEqual(yield* ask(loading, { call: CALL.LOAD, key: shared }), { entries });
      assert.deepEqual(yield* ask(manager, { call: CALL.LOAD, key: shared }), { entries });
      assert.deepEqual(yield* ask(stranger, { call: CALL.LOAD, key: shared }), { entries: null });
      yield* ask(stranger, { call: CALL.APPEND, key: shared, entries: [{ type: "forged" }] });
      yield* ask(stranger, { call: CALL.DELETE, key: shared });
      assert.deepEqual(yield* ask(loading, { call: CALL.LOAD, key: shared }), { entries });
      assert.deepEqual(yield* ask(loading, { call: CALL.LOAD, key: own }), { entries: null });
      assert.deepEqual(yield* ask(saving, { call: CALL.LOAD, key: own }), { entries });
    }),
  );

  it.effect("a save a fork finished becomes its Manager's checkpoint, and no one else's can", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const stranger = yield* openManagerAgent(yield* openAccount);
      const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));
      const ask = yield* standing;
      const version = randomUUID();
      const key = { projectKey: AGY_PROJECT, sessionId: version };
      const saved = { call: CALL.SAVED, key, session: "agy-session" };
      yield* beginForkCheckpoint(manager, { version, follows: null, turnIds: [] });
      yield* ask(fork, { call: CALL.APPEND, key, entries: [{ type: "base64", data: "" }] });

      yield* ask(stranger, saved);
      assert.ok(Option.isNone(yield* currentForkCheckpoint(manager)));

      yield* ask(fork, saved);
      assert.deepEqual(Option.getOrThrow(yield* currentForkCheckpoint(manager)), {
        version,
        session: "agy-session",
      });
    }),
  );
});
