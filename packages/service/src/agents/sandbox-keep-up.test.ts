import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writeAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import { recordAgentSandboxBeat } from "@repo/database/models/agent-sandbox-holds";
import { recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { registerDevice } from "@repo/database/models/device-store";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { turns } from "@repo/database/schemas/storage";
import {
  DEVICE_LAYOUT,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect } from "effect";
import { keepRunningSandboxesUp } from "./coder-host/reconcile.js";
import { touchedHeldSandbox, touchRunningTurnSandbox } from "./sandbox-use.js";

const MINUTE = Duration.toMillis(Duration.minutes(1));

const agentConversation = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  const [agent] = yield* Effect.flatMap(Database, (db) =>
    db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId)),
  );

  if (agent === undefined) return yield* Effect.die("the agent just written is gone");

  return { userId, agentId, conversationId: agent.conversationId };
});

it.layer(getTestDB())("sandbox keep-up", (it) => {
  it.effect.each([
    { name: "the bound, its deadline further off", deadlineIn: 15, keptFor: 15 },
    { name: "its deadline, nearer than the bound", deadlineIn: 7, keptFor: 12 },
    { name: "the idle window, for another account", deadlineIn: 15, keptFor: 10, other: true },
  ])("a running turn's heartbeat keeps its sandbox up past $name, by the put-away grace", (row) =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const { userId, conversationId } = yield* agentConversation;
      const now = yield* Clock.currentTimeMillis;
      sandboxes.stand({ name: "sandbox-heartbeat", expiresAt: now + MINUTE });

      yield* Effect.flatMap(Database, (db) =>
        db.insert(turns).values({
          userId,
          conversationId,
          origin: TURN_ORIGIN.TYPED,
          status: TURN_STATUS.RUNNING,
          queuedAt: new Date(now),
          startedAt: new Date(now),
          leaseUntil: new Date(now + row.deadlineIn * MINUTE),
        }),
      );

      const caller = "other" in row ? yield* openAccount : userId;

      yield* touchRunningTurnSandbox("sandbox-heartbeat", { userId: caller, conversationId }).pipe(
        Effect.provide(sandboxes.layer),
      );

      assert.equal(
        sandboxes.state.sandboxes.get("sandbox-heartbeat")?.expiresAt,
        now + row.keptFor * MINUTE,
      );
    }),
  );

  it.effect("the sweep extends only a held sandbox no event kept more than 3 minutes out", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const { agentId } = yield* agentConversation;
      const now = yield* Clock.currentTimeMillis;
      const use = { at: new Date(now), writtenBefore: new Date(now) };

      const kept = [
        { name: "sandbox-kept", endsIn: 4 },
        { name: "sandbox-missed", endsIn: 2 },
      ];

      for (const { name, endsIn } of kept) {
        sandboxes.stand({ name, expiresAt: now + endsIn * MINUTE });
        yield* recordAgentSandboxOpen(agentId, { sandboxName: name, ...use });
        yield* recordAgentSandboxBeat(
          name,
          { kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL, holder: "relay" },
          new Date(now),
        );
      }

      yield* keepRunningSandboxesUp(now).pipe(Effect.provide(sandboxes.layer));

      assert.deepEqual(
        kept.map(({ name }) => sandboxes.state.sandboxes.get(name)?.expiresAt),
        [now + 4 * MINUTE, now + 10 * MINUTE],
      );
    }),
  );

  it.effect(
    "an attached terminal's beat keeps its sandbox up though no row of it was written",
    () =>
      Effect.gen(function* () {
        const sandboxes = memorySandbox();
        const now = yield* Clock.currentTimeMillis;
        sandboxes.stand({ name: "sandbox-unrecorded", expiresAt: now + MINUTE });

        yield* touchedHeldSandbox("sandbox-unrecorded", {
          kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL,
          holder: "terminal-1",
        }).pipe(Effect.provide(sandboxes.layer));

        assert.equal(
          sandboxes.state.sandboxes.get("sandbox-unrecorded")?.expiresAt,
          now + 10 * MINUTE,
        );
      }),
  );

  it.effect("the sweep keeps a running turn's host VM up, as it keeps a cloud sandbox", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const { userId, agentId, conversationId } = yield* agentConversation;
      const now = yield* Clock.currentTimeMillis;
      const name = "sandbox-host-turn";
      sandboxes.stand({ name, expiresAt: now + MINUTE });
      const deviceId = randomUUID();
      yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

      yield* Effect.flatMap(Database, (db) =>
        Effect.all([
          db
            .update(agentTable)
            .set({
              machine: AGENT_MACHINE.DEVICE,
              sandboxProvider: SANDBOX_PROVIDER.HOST,
              deviceId,
            })
            .where(eq(agentTable.id, agentId)),
          writeAgentRunnerRecord(userId, "runner-session", {
            agentId,
            sandboxName: name,
            firstSequence: 0,
            fingerprint: null,
            permissionMode: null,
            sandboxSessionId: "sandbox-session",
            commandId: null,
          }),
          db.insert(turns).values({
            userId,
            conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.RUNNING,
            queuedAt: new Date(now),
            startedAt: new Date(now),
            leaseUntil: new Date(now + 15 * MINUTE),
          }),
        ]),
      );

      yield* keepRunningSandboxesUp(now).pipe(Effect.provide(sandboxes.layer));

      assert.equal(sandboxes.state.sandboxes.get(name)?.expiresAt, now + 10 * MINUTE);
    }),
  );
});
