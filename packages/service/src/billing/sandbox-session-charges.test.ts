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
import { InstaboxUsage } from "@repo/sandbox/instabox-usage";
import { memoryInstaboxUsage, memorySandbox, memorySandboxSessions } from "@repo/sandbox/testing";
import {
  type SandboxSession,
  SandboxSessions,
  SESSION_END,
  type SessionEnd,
} from "@repo/sandbox/vercel-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect, Layer, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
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
  const checks: {
    readonly sandboxName: string;
    readonly delay: Duration.Duration;
    readonly provider: string | undefined;
  }[] = [];

  const sends: (readonly string[])[] = [];

  const service = {
    check: (sandboxName: string, delay: Duration.Duration, provider?: string) =>
      Effect.sync(() => {
        checks.push({ sandboxName, delay, provider });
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
          session(unownedSandbox, SESSION_END.STOPPED, WHOLE),
          session(farSandbox, SESSION_END.STOPPED, { ...WHOLE, region: "xyz1" }),
          session(staleSandbox, SESSION_END.STOPPED, {
            durationMs: 60_000,
            createdAt: NOW.getTime() - 48 * HOUR_MS,
            stoppedAt: NOW.getTime() - 48 * HOUR_MS + 60_000,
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
          Effect.provideService(InstaboxUsage, memoryInstaboxUsage().service),
          Effect.provideService(UsageQueues, queues.service),
          Effect.provideService(BillingEnvironment, METRONOME_ON),
        );

        assert.deepEqual(yield* checkAll, [
          [1, 1],
          [1, 1],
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
          [0, 1],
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
          Effect.provideService(InstaboxUsage, memoryInstaboxUsage().service),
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
          Effect.provideService(InstaboxUsage, memoryInstaboxUsage().service),
          Effect.provideService(UsageQueues, queues.service),
          Effect.provideService(BillingEnvironment, METRONOME_PAUSED),
        );

        assert.deepEqual(
          [run.charged, queues.sends, queues.checks.map((check) => check.sandboxName)],
          [1, [], [sandboxName]],
        );
      }),
  );

  it.effect(
    "charges completed Instabox UTC hours once at Instabox rates, skips empty hours, and rechecks until paused",
    () =>
      Effect.gen(function* () {
        const createdAt = new Date("2026-11-16T08:15:00Z");
        const checkAt = new Date("2026-11-16T12:02:00Z");
        yield* TestClock.setTime(checkAt.getTime());

        const member = yield* openAccount;
        const acme = yield* openWorkspace(member);
        const sandboxName = `m_${randomUUID().slice(0, 8)}`;

        yield* recordSandboxOwner({
          sandboxName,
          organizationId: acme,
          agentId: null,
          userId: member,
          createdAt,
        });

        const instabox = memoryInstaboxUsage();
        instabox.hours.push(
          {
            sandboxId: sandboxName,
            hourStart: new Date("2026-11-16T08:00:00Z"),
            runningSeconds: 1800,
            vcpuSeconds: 7200,
            memGiBSeconds: 14400,
            diskGiBSeconds: 129600,
            egressBytes: 536_870_912,
          },
          {
            sandboxId: sandboxName,
            hourStart: new Date("2026-11-16T11:00:00Z"),
            runningSeconds: 3600,
            vcpuSeconds: 14400,
            memGiBSeconds: 28800,
            diskGiBSeconds: 129600,
            egressBytes: 0,
          },
        );
        instabox.active.add(sandboxName);

        const queues = recordingQueues();
        const sessions = memorySandboxSessions();

        const runOnce = consumeSandboxUsageCheck(sandboxName, SANDBOX_PROVIDER.INSTABOX).pipe(
          Effect.provideService(SandboxSessions, sessions.service),
          Effect.provideService(InstaboxUsage, instabox.service),
          Effect.provideService(UsageQueues, queues.service),
          Effect.provideService(BillingEnvironment, METRONOME_ON),
        );

        const first = yield* runOnce;

        expect(first.charged).toBe(2);
        expect(first.open).toBe(1);
        expect(queues.sends.map((ids) => ids.length)).toEqual([2]);
        expect(queues.checks).toHaveLength(1);
        expect(queues.checks[0]?.provider).toBe(SANDBOX_PROVIDER.INSTABOX);
        expect(Duration.toMinutes(queues.checks[0]!.delay)).toBe(60);

        const expectedHour1 = 8_000 + 9_000 + 10_000;
        const expectedHour2 = 16_000 + 18_000;

        expect(yield* workspaceMonthTotals(acme, checkAt)).toEqual([
          { kind: USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: expectedHour1 + expectedHour2 },
        ]);

        instabox.active.delete(sandboxName);
        queues.checks.length = 0;

        const second = yield* runOnce;

        expect(second.charged).toBe(0);
        expect(second.open).toBe(0);
        expect(queues.checks).toEqual([]);
      }),
  );

  it.effect(
    "books a final Instabox usage check on delete so the closing hour is metered after deletion",
    () =>
      Effect.gen(function* () {
        const deletedAt = new Date("2026-11-16T12:15:00Z");
        yield* TestClock.setTime(deletedAt.getTime());

        const member = yield* openAccount;
        const acme = yield* openWorkspace(member);
        const sandboxName = `m_${randomUUID().slice(0, 8)}`;

        yield* recordSandboxOwner({
          sandboxName,
          organizationId: acme,
          agentId: null,
          userId: member,
          createdAt: new Date("2026-11-16T12:05:00Z"),
        });

        const memory = memorySandbox({}, { name: SANDBOX_PROVIDER.INSTABOX });
        const sessions = memorySandboxSessions();
        const queues = recordingQueues();
        memory.stand({ name: sandboxName });

        yield* memory.service
          .delete(sandboxName)
          .pipe(
            Effect.provide(endedSessionsChargedOnDelete.pipe(Layer.provide(sessions.layer))),
            Effect.provideService(UsageQueues, queues.service),
          );

        expect(queues.checks).toHaveLength(1);
        expect(queues.checks[0]?.sandboxName).toBe(sandboxName);
        expect(queues.checks[0]?.provider).toBe(SANDBOX_PROVIDER.INSTABOX);
        expect(Duration.toMinutes(queues.checks[0]!.delay)).toBe(47);
      }),
  );
});
