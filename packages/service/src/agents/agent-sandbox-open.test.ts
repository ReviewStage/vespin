import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_STATUS, Sandbox } from "@repo/sandbox";
import { type MemorySandbox, memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect } from "effect";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import {
  agentSandboxOf,
  openAgentSandbox,
  putAwaySandbox,
  recordedSandbox,
  recordedSandboxName,
  reopenedOf,
  settledSandboxName,
} from "./agent-sandbox-open.js";
import { AgentImage } from "./coder-host/agent-image.js";

const openRecordedSandbox = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const sessionId = `wrun_${randomUUID()}`;
  const name = yield* settledSandboxName(sessionId, agentId);

  return { sessionId, agentId, name };
});

const forkedFrom = (sourceId: string, snapshot: string) =>
  Effect.gen(function* () {
    const fork = yield* openRecordedSandbox;

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({ startedFrom: { agentId: sourceId, steps: 1, totalSteps: 1, snapshot } })
        .where(eq(agentTable.id, fork.agentId)),
    );

    return fork;
  });

const reopened = (sandboxes: MemorySandbox, sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
    assert.ok(standing !== undefined);

    const { sandbox } = yield* openAgentSandbox(yield* reopenedOf(sessionId, standing));

    return sandbox;
  }).pipe(
    Effect.provideService(Sandbox, sandboxes.service),
    Effect.provideService(AgentImage, fixtureAgentImage()),
  );

const putAway = (sandboxes: MemorySandbox, sessionId: string, name: string) =>
  Effect.gen(function* () {
    const standing = sandboxes.state.sandboxes.get(name);
    assert.ok(standing !== undefined);

    yield* putAwaySandbox(sandboxes.service, {
      name,
      running: standing.running,
      session: sessionId,
    });
  });

it.layer(getTestDB())("an agent's sandbox looked up by its session", (it) => {
  it.effect(
    "one made before its instance was recorded is found under the name it was made with, and recorded",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sessionId = `wrun_${randomUUID()}`;
        const digest = createHash("sha256").update(sessionId).digest("hex");
        const name = `agent-sandbox-${digest.slice(0, 32)}`;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });

        const found = yield* agentSandboxOf(sandboxes.service, sessionId);

        assert.equal(found?.name, name);
        assert.equal(yield* recordedSandboxName(sessionId), name);
      }),
  );
});

it.layer(getTestDB())("an agent's sandbox put away at the end of its turn", (it) => {
  it.effect(
    "is saved as its own snapshot and deleted, opens again from that snapshot, and keeps only the newest",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });

        yield* putAway(sandboxes, sessionId, name);

        assert.equal(sandboxes.state.sandboxes.has(name), false);
        const first = (yield* recordedSandbox(sessionId))?.savedAs;
        assert.ok(first !== undefined);
        assert.equal(
          (yield* agentSandboxOf(sandboxes.service, sessionId))?.status,
          SANDBOX_STATUS.STOPPED,
        );

        const resumed = yield* reopened(sandboxes, sessionId);

        assert.equal(resumed.name, name);
        assert.deepEqual(sandboxes.state.sandboxes.get(name)?.from, { snapshotId: first });

        yield* putAway(sandboxes, sessionId, name);

        const second = (yield* recordedSandbox(sessionId))?.savedAs;
        assert.ok(second !== undefined && second !== first);
        assert.deepEqual([...sandboxes.state.goneSnapshots], [first]);
      }),
  );

  it.effect(
    "whose snapshot expired fails the open as unavailable for good and forgets the snapshot",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        yield* putAway(sandboxes, sessionId, name);
        const saved = (yield* recordedSandbox(sessionId))?.savedAs;
        assert.ok(saved !== undefined);
        sandboxes.state.goneSnapshots.add(saved);

        const failure = yield* Effect.flip(reopened(sandboxes, sessionId));

        assert.equal(failure._tag, "SandboxUnavailable");
        assert.equal("retryable" in failure && failure.retryable, false);
        assert.equal(sandboxes.state.sandboxes.has(name), false);
        assert.equal((yield* recordedSandbox(sessionId))?.savedAs, undefined);
      }),
  );

  it.effect(
    "whose snapshot was taken but never recorded opens from that newer snapshot, not the older one",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        yield* putAway(sandboxes, sessionId, name);
        const older = (yield* recordedSandbox(sessionId))?.savedAs;
        const resumed = yield* reopened(sandboxes, sessionId);
        const unrecorded = yield* sandboxes.service.snapshot(resumed, Duration.days(1));

        yield* reopened(sandboxes, sessionId);

        assert.deepEqual(sandboxes.state.sandboxes.get(name)?.from, { snapshotId: unrecorded });
        assert.equal((yield* recordedSandbox(sessionId))?.savedAs, unrecorded);
        assert.deepEqual([...sandboxes.state.goneSnapshots], [older]);
      }),
  );

  it.effect(
    "keeps the snapshot a fork starts from past the source's next put-away, and releases it once the fork's own is saved",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });
        yield* putAway(sandboxes, sessionId, name);
        const started = (yield* recordedSandbox(sessionId))?.savedAs;
        assert.ok(started !== undefined);
        const fork = yield* forkedFrom(agentId, started);

        yield* reopened(sandboxes, sessionId);
        yield* putAway(sandboxes, sessionId, name);

        assert.equal(sandboxes.state.goneSnapshots.has(started), false);

        sandboxes.stand({
          name: fork.name,
          tags: { sessionId: fork.sessionId, agentId: fork.agentId },
        });
        yield* putAway(sandboxes, fork.sessionId, fork.name);

        assert.equal(sandboxes.state.goneSnapshots.has(started), true);
      }),
  );

  it.effect(
    "whose own drive could not be moved onto its disk takes no snapshot and keeps its sandbox",
    () =>
      Effect.gen(function* () {
        const { sessionId, agentId, name } = yield* openRecordedSandbox;

        const sandboxes = memorySandbox({
          run: (command) =>
            command.ask.command === "sudo" && command.ask.args.at(-2) === "move"
              ? { exitCode: 1, stdout: "", stderr: "umount: target is busy" }
              : undefined,
        });

        sandboxes.stand({ name, tags: { sessionId, agentId } });

        const failure = yield* Effect.flip(putAway(sandboxes, sessionId, name));

        assert.equal(failure._tag, "SandboxUnavailable");
        assert.equal(sandboxes.state.snapshots.length, 0);
        assert.equal(sandboxes.state.sandboxes.has(name), true);
        assert.equal((yield* recordedSandbox(sessionId))?.savedAs, undefined);
      }),
  );
});
