import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import {
  workspaceMonthMemberTotals,
  workspaceMonthTotals,
} from "@repo/database/models/usage-charges";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import { memorySandbox, memorySandboxSessions } from "@repo/sandbox/testing";
import {
  type SandboxSession,
  SandboxSessions,
  SESSION_END,
  type SessionEnd,
} from "@repo/sandbox/vercel-usage";
import { Duration, Effect, Layer, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { BillingEnvironment, type BillingEnvironmentValues } from "./billing-environment.js";
import {
  consumeSandboxUsageCheck,
  endedSessionsChargedOnDelete,
  UsageQueues,
} from "./usage-queues.js";

const NOW = new Date("2026-11-16T12:00:00Z");
const HOUR_MS = 3_600_000;

const METRONOME_ON: BillingEnvironmentValues = {
  live: true,
  metronome: {
    apiToken: Redacted.make("metronome-test-token"),
    rateCardId: "rate-card-1",
    creditProductId: "credit-product-1",
  },
  metronomeWebhookSecret: undefined,
  stripeSecretKey: undefined,
  stripeWebhookSecret: undefined,
  exemptWorkspaceId: undefined,
};

const METRONOME_PAUSED: BillingEnvironmentValues = { ...METRONOME_ON, metronome: undefined };

const WHOLE = {
  durationMs: 60_000,
  activeCpuMs: 0,
  networkTransfer: { ingressBytes: 0, egressBytes: 0 },
} as const;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

function recordingQueues() {
  const checks: { readonly sandboxName: string; readonly delay: Duration.Duration }[] = [];
  const sends: (readonly string[])[] = [];

  const service = {
    check: (sandboxName: string, delay: Duration.Duration) =>
      Effect.sync(() => {
        checks.push({ sandboxName, delay });
      }),
    send: (chargeIds: readonly string[]) =>
      Effect.sync(() => {
        sends.push(chargeIds);
      }),
  };

  return { checks, sends, service };
}

function session(
  sandboxName: string,
  ended: SessionEnd | undefined,
  figures: Partial<SandboxSession>,
): SandboxSession {
  const createdAt = NOW.getTime() - 2 * HOUR_MS;

  return {
    id: `sbx_${randomUUID()}`,
    sandboxName,
    ended,
    status: ended ?? "running",
    region: "iad1",
    vcpus: 4,
    memoryMb: 8192,
    createdAt,
    startedAt: createdAt,
    stoppedAt: ended === undefined ? undefined : createdAt + (figures.durationMs ?? 0),
    durationMs: undefined,
    activeCpuMs: undefined,
    networkTransfer: undefined,
    ...figures,
  };
}

it.layer(getTestDB())("sandbox sessions in the usage ledger", (it) => {
  it.effect(
    "charges each ended session of an owned sandbox once, at its region's rates, publishes its unsent charges, and checks again while a session is up or awaits its figures",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW.getTime());
        const member = yield* openAccount;
        const acme = yield* openWorkspace(member);
        const agentSandbox = `agent-sandbox-${randomUUID()}`;
        const driveSandbox = `agent-sandbox-${randomUUID()}`;
        const farSandbox = `agent-sandbox-${randomUUID()}`;
        const unownedSandbox = `agent-sandbox-${randomUUID()}`;
        const staleSandbox = `agent-sandbox-${randomUUID()}`;

        for (const [sandboxName, userId] of [
          [agentSandbox, member],
          [driveSandbox, null],
          [farSandbox, member],
          [staleSandbox, member],
        ] as const) {
          yield* recordSandboxOwner({
            sandboxName,
            organizationId: acme,
            agentId: null,
            userId,
            createdAt: NOW,
          });
        }

        const memory = memorySandboxSessions();
        memory.sessions.push(
          session(agentSandbox, SESSION_END.STOPPED, {
            durationMs: 18_277,
            activeCpuMs: 21_780,
            networkTransfer: { ingressBytes: 41_246_989, egressBytes: 1_288_336 },
          }),
          session(agentSandbox, undefined, { durationMs: undefined }),
          session(driveSandbox, SESSION_END.FAILED, {
            region: "sfo1",
            memoryMb: 4096,
            durationMs: 61_000,
            activeCpuMs: 5_000,
            networkTransfer: { ingressBytes: 0, egressBytes: 9_000_000_000 },
          }),
          session(driveSandbox, SESSION_END.STOPPED, { durationMs: 60_000 }),
          session(driveSandbox, SESSION_END.STOPPED, { ...WHOLE, stoppedAt: undefined }),
          session(unownedSandbox, SESSION_END.STOPPED, WHOLE),
          session(farSandbox, SESSION_END.STOPPED, { ...WHOLE, region: "xyz1" }),
          session(staleSandbox, SESSION_END.STOPPED, {
            durationMs: 60_000,
            createdAt: NOW.getTime() - 48 * HOUR_MS,
            stoppedAt: NOW.getTime() - 48 * HOUR_MS + 60_000,
          }),
          session(staleSandbox, SESSION_END.FAILED, {
            ...WHOLE,
            createdAt: NOW.getTime() - 48 * HOUR_MS,
            stoppedAt: undefined,
          }),
        );

        const queues = recordingQueues();

        const checkAll = Effect.forEach(
          [
            agentSandbox,
            driveSandbox,
            unownedSandbox,
            farSandbox,
            staleSandbox,
            "agent-sandbox-gone",
          ],
          (sandboxName) =>
            consumeSandboxUsageCheck(sandboxName).pipe(
              Effect.map((run) => [run.charged, run.open] as const),
            ),
        ).pipe(
          Effect.provideService(SandboxSessions, memory.service),
          Effect.provideService(UsageQueues, queues.service),
          Effect.provideService(BillingEnvironment, METRONOME_ON),
        );

        assert.deepEqual(yield* checkAll, [
          [1, 1],
          [1, 2],
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ]);

        assert.deepEqual(
          queues.checks.map((check) => [check.sandboxName, Duration.toMinutes(check.delay)]),
          [
            [agentSandbox, 5],
            [driveSandbox, 5],
          ],
        );
        assert.deepEqual(
          queues.sends.map((ids) => ids.length),
          [1, 1],
        );

        assert.deepEqual(yield* checkAll, [
          [0, 1],
          [0, 2],
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ]);
        assert.deepEqual(queues.sends.slice(2), queues.sends.slice(0, 2));

        assert.deepEqual(yield* workspaceMonthTotals(acme, NOW), [
          { kind: USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 3_794 + 3_920 },
        ]);

        const byMember = yield* workspaceMonthMemberTotals(acme, NOW);

        assert.deepEqual(
          new Map(byMember.map((total) => [total.userId, total.amountMicroUsd])),
          new Map([
            [member, 3_794],
            [null, 3_920],
          ]),
        );
      }),
  );

  it.effect(
    "charges a deleted sandbox's ended sessions as it is deleted, and its check publishes a send the delete failed to publish",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        const acme = yield* openWorkspace(member);
        const sandboxName = `agent-sandbox-${randomUUID()}`;

        yield* recordSandboxOwner({
          sandboxName,
          organizationId: acme,
          agentId: null,
          userId: member,
          createdAt: NOW,
        });

        const memory = memorySandbox();
        const sessions = memorySandboxSessions();
        memory.stand({ name: sandboxName });
        sessions.sessions.push(session(sandboxName, SESSION_END.STOPPED, { durationMs: 60_000 }));

        const refusing = {
          ...recordingQueues().service,
          send: () => Effect.die(new Error("the queue did not take it")),
        };

        yield* memory.service
          .delete(sandboxName)
          .pipe(
            Effect.provide(endedSessionsChargedOnDelete.pipe(Layer.provide(sessions.layer))),
            Effect.provideService(UsageQueues, refusing),
          );

        assert.deepEqual(yield* workspaceMonthTotals(acme, NOW), [
          { kind: USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 2_827 },
        ]);

        const queues = recordingQueues();

        yield* consumeSandboxUsageCheck(sandboxName).pipe(
          Effect.provideService(SandboxSessions, sessions.service),
          Effect.provideService(UsageQueues, queues.service),
          Effect.provideService(BillingEnvironment, METRONOME_ON),
        );

        assert.deepEqual([queues.sends.map((ids) => ids.length), queues.checks], [[1], []]);
      }),
  );

  it.effect(
    "charges a sandbox's ended sessions and checks again while Metronome is paused, but publishes no send",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW.getTime());
        const member = yield* openAccount;
        const acme = yield* openWorkspace(member);
        const sandboxName = `agent-sandbox-${randomUUID()}`;

        yield* recordSandboxOwner({
          sandboxName,
          organizationId: acme,
          agentId: null,
          userId: member,
          createdAt: NOW,
        });

        const memory = memorySandboxSessions();
        memory.sessions.push(
          session(sandboxName, SESSION_END.STOPPED, WHOLE),
          session(sandboxName, undefined, { durationMs: undefined }),
        );

        const queues = recordingQueues();

        const run = yield* consumeSandboxUsageCheck(sandboxName).pipe(
          Effect.provideService(SandboxSessions, memory.service),
          Effect.provideService(UsageQueues, queues.service),
          Effect.provideService(BillingEnvironment, METRONOME_PAUSED),
        );

        assert.deepEqual(
          [run.charged, queues.sends, queues.checks.map((check) => check.sandboxName)],
          [1, [], [sandboxName]],
        );
      }),
  );
});
