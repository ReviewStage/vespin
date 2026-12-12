import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_STATUS, Sandbox } from "@repo/sandbox";
import { type MemorySandbox, memorySandbox } from "@repo/sandbox/testing";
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

  it.effect("that holds its own drive is only stopped, since a snapshot leaves a drive out", () =>
    Effect.gen(function* () {
      const { sessionId, agentId, name } = yield* openRecordedSandbox;
      const sandboxes = memorySandbox();
      sandboxes.stand({ name, tags: { sessionId, agentId } });
      sandboxes.state.drives.set(`${name}-drive`, { name: `${name}-drive`, forkedFrom: undefined });

      yield* putAway(sandboxes, sessionId, name);

      assert.equal((yield* sandboxes.service.get(name))?.status, SANDBOX_STATUS.STOPPED);
      assert.equal((yield* recordedSandbox(sessionId))?.savedAs, undefined);
    }),
  );
});
