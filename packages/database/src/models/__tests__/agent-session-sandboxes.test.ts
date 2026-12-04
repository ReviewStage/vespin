import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER as PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentRunnerRecord } from "../../schemas/agent-runner-record.js";
import { SANDBOX_PROVIDER } from "../../schemas/agent-session-sandbox.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { idleAgentSandboxes, recordAgentSandboxOpen } from "../agent-sandboxes.js";
import {
  forgetSessionSnapshot,
  instanceSnapshotOf,
  recordSessionSnapshot,
  sessionSandboxOf,
  settledSessionSandbox,
  UNKNOWN_SANDBOX_PROVIDER,
} from "../agent-session-sandboxes.js";

const MIGRATION = "20261210190200_agent_session_sandbox";

const RECORDED_AT = new Date("2026-12-04T12:00:00Z");

const openSession = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  return { userId, ask: { agentId, sessionId: `wrun_${randomUUID()}`, recordedAt: RECORDED_AT } };
});

const minting = (made: string[]) =>
  Effect.gen(function* () {
    const instanceId = `m_${randomUUID()}`;
    yield* Effect.yieldNow;
    made.push(instanceId);

    return { provider: SANDBOX_PROVIDER.VERCEL, instanceId };
  });

it.layer(getTestDB())("a session's sandbox instance", (it) => {
  it.effect("settled by two racing launches is made once, and both launches get it", () =>
    Effect.gen(function* () {
      const { ask } = yield* openSession;
      const made: string[] = [];

      const settled = yield* Effect.all(
        [
          settledSessionSandbox(ask, SANDBOX_PROVIDER.VERCEL, minting(made)),
          settledSessionSandbox(ask, SANDBOX_PROVIDER.VERCEL, minting(made)),
        ],
        { concurrency: "unbounded" },
      );

      assert.equal(made.length, 1);
      assert.deepEqual(
        settled.map((each) => each.instanceId),
        [made[0], made[0]],
      );
      assert.deepEqual(
        yield* sessionSandboxOf(ask.sessionId),
        Option.some({
          agentId: ask.agentId,
          provider: SANDBOX_PROVIDER.VERCEL,
          instanceId: made[0],
          snapshotId: null,
          snapshotAt: null,
        }),
      );
    }),
  );

  it.effect(
    "on a provider this build does not know reads as unknown and is replaced when settled",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* openSession;
        yield* Effect.flatMap(
          SqlClient.SqlClient,
          (client) =>
            client`insert into agent_session_sandbox (session_id, agent_id, provider, instance_id, recorded_at) values (${ask.sessionId}, ${ask.agentId}, 'elsewhere', 'm_elsewhere', ${ask.recordedAt})`,
        );

        assert.deepEqual(
          yield* sessionSandboxOf(ask.sessionId),
          Option.some({
            agentId: ask.agentId,
            provider: UNKNOWN_SANDBOX_PROVIDER,
            instanceId: "m_elsewhere",
            snapshotId: null,
            snapshotAt: null,
          }),
        );

        const made: string[] = [];
        const settled = yield* settledSessionSandbox(ask, SANDBOX_PROVIDER.VERCEL, minting(made));

        assert.deepEqual(settled, { provider: SANDBOX_PROVIDER.VERCEL, instanceId: made[0] });
      }),
  );

  it.effect(
    "of a session that ran before instances were recorded is backfilled under its sandbox's name",
    () =>
      Effect.gen(function* () {
        const {
          userId,
          ask: { agentId, sessionId },
        } = yield* openSession;

        yield* Database.use((db) =>
          db.insert(agentRunnerRecord).values({
            userId,
            sessionId,
            agentId,
            sandboxName: "agent-sandbox-written-by-the-runner",
            firstSequence: 1,
          }),
        );

        const backfill =
          (yield* migrationStatements(MIGRATION)).at(-1) ?? assert.fail("no backfill");

        yield* Effect.flatMap(SqlClient.SqlClient, (client) => client.unsafe(backfill));

        const digest = createHash("sha256").update(sessionId).digest("hex");

        assert.deepEqual(
          yield* sessionSandboxOf(sessionId),
          Option.some({
            agentId,
            provider: SANDBOX_PROVIDER.VERCEL,
            instanceId: `agent-sandbox-${digest.slice(0, 32)}`,
            snapshotId: null,
            snapshotAt: null,
          }),
        );
      }),
  );

  it.effect("keeps a snapshot only for the instance it holds, and forgets only that snapshot", () =>
    Effect.gen(function* () {
      const { ask } = yield* openSession;
      const made: string[] = [];

      const { instanceId } = yield* settledSessionSandbox(
        ask,
        SANDBOX_PROVIDER.VERCEL,
        minting(made),
      );

      assert.equal(
        yield* recordSessionSnapshot(
          ask.sessionId,
          "m_replaced",
          "snap_stale",
          new Date("2026-12-04T12:00:00Z"),
        ),
        false,
      );
      assert.equal(
        yield* recordSessionSnapshot(
          ask.sessionId,
          instanceId,
          "snap_first",
          new Date("2026-12-04T12:00:00Z"),
        ),
        true,
      );
      yield* recordSessionSnapshot(
        ask.sessionId,
        instanceId,
        "snap_second",
        new Date("2026-12-04T12:00:00Z"),
      );
      yield* forgetSessionSnapshot(ask.sessionId, "snap_first");

      assert.deepEqual(
        yield* instanceSnapshotOf(ask.agentId, instanceId),
        Option.some({ sessionId: ask.sessionId, snapshotId: "snap_second" }),
      );

      yield* forgetSessionSnapshot(ask.sessionId, "snap_second");

      assert.deepEqual(yield* instanceSnapshotOf(ask.agentId, instanceId), Option.none());
    }),
  );

  it.effect(
    "reads as idle only a live sandbox of a swept provider, last used between the bounds and not put away since",
    () =>
      Effect.gen(function* () {
        const opened = (at: string) =>
          Effect.gen(function* () {
            const { userId, ask } = yield* openSession;

            const { instanceId } = yield* settledSessionSandbox(
              ask,
              SANDBOX_PROVIDER.VERCEL,
              minting([]),
            );

            yield* recordAgentSandboxOpen(ask.agentId, {
              sandboxName: instanceId,
              at: new Date(at),
              writtenBefore: new Date(at),
            });

            return {
              sandboxName: instanceId,
              agentId: ask.agentId,
              userId,
              sessionId: ask.sessionId,
            };
          });

        const putAway = (sandbox: { sandboxName: string; sessionId: string }, at: string) =>
          recordSessionSnapshot(sandbox.sessionId, sandbox.sandboxName, "snap_saved", new Date(at));

        yield* opened("2026-12-04T11:40:00Z");
        const idle = yield* opened("2026-12-04T11:52:00Z");
        yield* opened("2026-12-04T11:57:00Z");
        yield* putAway(yield* opened("2026-12-04T11:53:00Z"), "2026-12-04T11:54:00Z");
        const resumed = yield* opened("2026-12-04T11:51:00Z");
        yield* putAway(resumed, "2026-12-04T11:50:00Z");
        const onHost = yield* opened("2026-12-04T11:52:30Z");
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ sandboxProvider: PROVIDER.HOST })
            .where(eq(agentTable.id, onHost.agentId)),
        );

        const read = yield* idleAgentSandboxes(
          new Date("2026-12-04T11:55:00Z"),
          new Date("2026-12-04T11:48:00Z"),
          10,
          [PROVIDER.VERCEL],
        );

        assert.deepEqual(read, [resumed, idle]);
      }),
  );
});
