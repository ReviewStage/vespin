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
import { usageChargeTable } from "@repo/database/schemas/usage-charge";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import {
  type MemoryInstaboxHour,
  memoryInstaboxUsage,
  memorySandbox,
  memorySandboxSessions,
} from "@repo/sandbox/testing";
import { type SandboxSession, SESSION_END, type SessionEnd } from "@repo/sandbox/vercel-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Clock, Duration, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { type SandboxUsageMeter, SandboxUsageMeters } from "./sandbox-usage-meter.js";
import {
  bookSandboxUsageCheck,
  consumeSandboxUsageCheck,
  sandboxUsageChecksHandler,
  sandboxUsageMeters,
  type UsageQueueServices,
  UsageQueues,
  usageChargedOnDelete,
  usageQueuesOver,
} from "./usage-queues.js";

const NOW = new Date("2026-11-16T12:00:00Z");
const HOUR_MS = 3_600_000;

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

const storedCharges = (sandboxName: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ figures: usageChargeTable.figures, amount: usageChargeTable.amountMicroUsd })
      .from(usageChargeTable)
      .where(eq(sql`${usageChargeTable.figures} ->> 'sandboxName'`, sandboxName)),
  );

const BYO = "byo";

const FREE_METER: SandboxUsageMeter = {
  firstCheckDelay: Effect.succeed(Duration.minutes(20)),
  check: (sandboxName) =>
    Effect.succeed({
      records: [
        {
          sourceId: `run_${sandboxName}`,
          sandboxName,
          occurredAt: NOW,
          billedMinutes: 90,
          amountMicroUsd: 0,
          figures: { durationMs: 90 * 60_000, provider: BYO },
        },
      ],
    }),
  beforeDelete: () => Effect.succeed([]),
};

function recordingQueues() {
  const checks: {
    readonly sandboxName: string;
    readonly provider: string;
    readonly delay: Duration.Duration;
  }[] = [];

  const service = usageQueuesOver(new Map([[BYO, FREE_METER]]), (metered, delay) =>
    Effect.sync(() => {
      checks.push({ ...metered, delay });
    }),
  );

  return { checks, service };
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

function instaboxHour(
  sandboxName: string,
  from: string,
  runningSeconds: number,
  egressBytes = 0,
): MemoryInstaboxHour {
  return {
    sandboxName,
    from: new Date(from),
    runningSeconds,
    vcpuSeconds: 4 * runningSeconds,
    memGibSeconds: 8 * runningSeconds,
    diskGibSeconds: 36 * 3_600,
    egressBytes,
  };
}

const queueDelivery = (message: Readonly<Record<string, string>>) =>
  new Request("https://app.test/queue", {
    method: "POST",
    headers: {
      "ce-type": "com.vercel.queue.v2beta",
      "ce-vqsqueuename": "sandbox-usage-checks",
      "ce-vqsconsumergroup": "default",
      "ce-vqsmessageid": "message-1",
      "ce-vqsreceipthandle": "receipt-1",
      "ce-vqsdeliverycount": "1",
      "ce-vqscreatedat": "2026-12-24T00:00:00.000Z",
      "content-type": "application/json",
    },
    body: JSON.stringify(message),
  });

const UNEXPIRED_TOKEN = ["{}", JSON.stringify({ exp: 4_102_444_800 }), "synthetic"]
  .map((part) => Buffer.from(part).toString("base64url"))
  .join(".");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.layer(getTestDB())("sandbox sessions in the usage ledger", (it) => {
  it.effect(
    "charges each ended session of an owned sandbox once, at its region's rates, and checks again while a session is up or awaits its figures",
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
            consumeSandboxUsageCheck({ sandboxName, provider: SANDBOX_PROVIDER.VERCEL }).pipe(
              Effect.map((run) => run.charged),
            ),
        ).pipe(
          Effect.provide(
            sandboxUsageMeters.pipe(
              Layer.provide(Layer.merge(memory.layer, memoryInstaboxUsage().layer)),
            ),
          ),
          Effect.provideService(UsageQueues, queues.service),
        );

        assert.deepEqual(yield* checkAll, [1, 1, 0, 0, 0, 0]);

        assert.deepEqual(
          queues.checks.map((check) => [
            check.sandboxName,
            check.provider,
            Duration.toMinutes(check.delay),
          ]),
          [
            [agentSandbox, SANDBOX_PROVIDER.VERCEL, 5],
            [driveSandbox, SANDBOX_PROVIDER.VERCEL, 5],
          ],
        );

        assert.deepEqual(yield* checkAll, [0, 0, 0, 0, 0, 0]);

        assert.deepEqual(
          queues.checks.slice(2).map((check) => check.sandboxName),
          [agentSandbox, driveSandbox],
        );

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
    "charges a deleted sandbox's ended sessions as it is deleted, and its later check charges nothing more",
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

        const meters = sandboxUsageMeters.pipe(
          Layer.provide(Layer.merge(sessions.layer, memoryInstaboxUsage().layer)),
        );

        memory.stand({ name: sandboxName });
        sessions.sessions.push(session(sandboxName, SESSION_END.STOPPED, { durationMs: 60_000 }));

        yield* memory.service
          .delete(sandboxName)
          .pipe(Effect.provide(usageChargedOnDelete.pipe(Layer.provide(meters))));

        const charged = [{ kind: USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 2_827 }];
        assert.deepEqual(yield* workspaceMonthTotals(acme, NOW), charged);
        assert.deepEqual(yield* storedCharges(sandboxName), [
          {
            figures: {
              sandboxName,
              status: SESSION_END.STOPPED,
              region: "iad1",
              vcpus: 4,
              memoryMb: 8192,
              startedAt: NOW.getTime() - 2 * HOUR_MS,
              stoppedAt: NOW.getTime() - 2 * HOUR_MS + 60_000,
              durationMs: 60_000,
              billedMinutes: 1,
              activeCpuMs: null,
              ingressBytes: null,
              egressBytes: null,
              cpuMicroUsdPerHour: 128_000,
              memoryMicroUsdPerGbHour: 21_200,
              transferMicroUsdPerGb: 150_000,
            },
            amount: 2_827,
          },
        ]);

        const queues = recordingQueues();

        const run = yield* consumeSandboxUsageCheck({
          sandboxName,
          provider: SANDBOX_PROVIDER.VERCEL,
        }).pipe(Effect.provide(meters), Effect.provideService(UsageQueues, queues.service));

        assert.deepEqual([run.charged, queues.checks], [0, []]);
        assert.deepEqual(yield* workspaceMonthTotals(acme, NOW), charged);
      }),
  );

  it.effect(
    "charges each closed UTC hour an Instabox sandbox ran once, and checks hourly until an hour opens without it",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-11-16T10:20:00Z"));
        const member = yield* openAccount;
        const acme = yield* openWorkspace(member);
        const sandboxName = `m_${randomUUID()}`;
        const instabox = memoryInstaboxUsage();
        const checks: Date[] = [];

        const meters = sandboxUsageMeters.pipe(
          Layer.provide(Layer.merge(memorySandboxSessions().layer, instabox.layer)),
        );

        yield* recordSandboxOwner({
          sandboxName,
          organizationId: acme,
          agentId: null,
          userId: member,
          createdAt: NOW,
        });

        yield* Effect.gen(function* () {
          const queues = usageQueuesOver(yield* SandboxUsageMeters, (_metered, delay) =>
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis;
              checks.push(new Date(now + Duration.toMillis(delay)));
            }),
          );

          const metered = { sandboxName, provider: SANDBOX_PROVIDER.INSTABOX };

          const checkedAt = (at: string) =>
            Effect.gen(function* () {
              yield* TestClock.setTime(Date.parse(at));

              return (yield* consumeSandboxUsageCheck(metered)).charged;
            }).pipe(Effect.provideService(UsageQueues, queues));

          yield* bookSandboxUsageCheck(metered).pipe(Effect.provideService(UsageQueues, queues));

          instabox.hours.push(
            instaboxHour(sandboxName, "2026-11-16T10:00:00Z", 1_800, 536_870_912),
            instaboxHour(sandboxName, "2026-11-16T11:00:00Z", 3_600),
          );
          assert.equal(yield* checkedAt("2026-11-16T11:05:00Z"), 1);
          assert.equal(yield* checkedAt("2026-11-16T11:05:00Z"), 0);

          instabox.hours.push(
            instaboxHour(sandboxName, "2026-11-16T12:00:00Z", 0),
            instaboxHour(sandboxName, "2026-11-16T13:00:00Z", 61),
          );
          assert.equal(yield* checkedAt("2026-11-16T13:05:00Z"), 1);
          assert.equal(yield* checkedAt("2026-11-16T14:05:00Z"), 1);
        }).pipe(Effect.provide(meters));

        assert.deepEqual(
          checks.map((due) => due.toISOString()),
          [
            "2026-11-16T11:05:00.000Z",
            "2026-11-16T12:05:00.000Z",
            "2026-11-16T12:05:00.000Z",
            "2026-11-16T14:05:00.000Z",
          ],
        );

        const charges = yield* Effect.flatMap(Database, (db) =>
          db
            .select({
              sourceId: usageChargeTable.sourceId,
              occurredAt: usageChargeTable.occurredAt,
              amount: usageChargeTable.amountMicroUsd,
              figures: usageChargeTable.figures,
            })
            .from(usageChargeTable)
            .where(eq(usageChargeTable.organizationId, acme))
            .orderBy(usageChargeTable.occurredAt),
        );

        assert.deepEqual(
          charges.map((charge) => [charge.sourceId, charge.amount, charge.figures.billedMinutes]),
          [
            [`instabox:${sandboxName}:2026-11-16T10:00:00.000Z`, 8_000 + 9_000 + 10_000, 30],
            [`instabox:${sandboxName}:2026-11-16T11:00:00.000Z`, 16_000 + 18_000, 60],
            [`instabox:${sandboxName}:2026-11-16T13:00:00.000Z`, 576, 2],
          ],
        );

        assert.deepEqual(charges[0], {
          sourceId: `instabox:${sandboxName}:2026-11-16T10:00:00.000Z`,
          occurredAt: new Date("2026-11-16T10:00:00Z"),
          amount: 27_000,
          figures: {
            sandboxName,
            provider: SANDBOX_PROVIDER.INSTABOX,
            billedMinutes: 30,
            durationMs: 1_800_000,
            vcpuSeconds: 7_200,
            memGibSeconds: 14_400,
            diskGibSeconds: 129_600,
            egressBytes: 536_870_912,
            vcpuMicroUsdPerHour: 4_000,
            memoryMicroUsdPerGibHour: 2_250,
            egressMicroUsdPerGib: 20_000,
          },
        });
      }),
  );

  it.effect("charges an Instabox sandbox resumed after a month idle in a few reads", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const acme = yield* openWorkspace(member);
      const sandboxName = `m_${randomUUID()}`;
      const instabox = memoryInstaboxUsage();

      yield* recordSandboxOwner({
        sandboxName,
        organizationId: acme,
        agentId: null,
        userId: member,
        createdAt: NOW,
      });

      const checkedAt = (at: string) =>
        Effect.gen(function* () {
          yield* TestClock.setTime(Date.parse(at));

          return (yield* consumeSandboxUsageCheck({
            sandboxName,
            provider: SANDBOX_PROVIDER.INSTABOX,
          })).charged;
        }).pipe(
          Effect.provide(
            sandboxUsageMeters.pipe(
              Layer.provide(Layer.merge(memorySandboxSessions().layer, instabox.layer)),
            ),
          ),
          Effect.provideService(UsageQueues, recordingQueues().service),
        );

      instabox.hours.push(instaboxHour(sandboxName, "2026-11-16T10:00:00Z", 3_600));
      assert.equal(yield* checkedAt("2026-11-16T11:05:00Z"), 1);

      instabox.hours.push(instaboxHour(sandboxName, "2026-12-16T10:00:00Z", 3_600));
      instabox.reads.length = 0;
      assert.equal(yield* checkedAt("2026-12-16T11:05:00Z"), 1);
      assert.ok(instabox.reads.length < 25, `${instabox.reads.length} reads`);
    }),
  );

  it.effect("meters each sandbox by its provider's meter, and one with no meter not at all", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const acme = yield* openWorkspace(member);
      const sandboxName = `agent-sandbox-${randomUUID()}`;
      const queues = recordingQueues();

      yield* recordSandboxOwner({
        sandboxName,
        organizationId: acme,
        agentId: null,
        userId: member,
        createdAt: NOW,
      });

      const runs = yield* Effect.gen(function* () {
        yield* bookSandboxUsageCheck({ sandboxName, provider: "unmetered" });
        yield* bookSandboxUsageCheck({ sandboxName, provider: BYO });

        return [
          yield* consumeSandboxUsageCheck({ sandboxName, provider: "unmetered" }),
          yield* consumeSandboxUsageCheck({ sandboxName, provider: BYO }),
        ];
      }).pipe(
        Effect.provideService(SandboxUsageMeters, new Map([[BYO, FREE_METER]])),
        Effect.provideService(UsageQueues, queues.service),
      );

      assert.deepEqual(
        runs.map((run) => run.charged),
        [0, 1],
      );
      assert.deepEqual(queues.checks, [
        { sandboxName, provider: BYO, delay: Duration.minutes(20) },
      ]);

      assert.deepEqual(yield* storedCharges(sandboxName), [
        {
          figures: { sandboxName, billedMinutes: 90, durationMs: 90 * 60_000, provider: BYO },
          amount: 0,
        },
      ]);
    }),
  );

  it.effect("reads a queued check that names no provider as Vercel's", () =>
    Effect.gen(function* () {
      vi.stubEnv("VERCEL_OIDC_TOKEN", UNEXPIRED_TOKEN);
      vi.stubEnv("VERCEL_REGION", "iad1");
      vi.stubEnv("VERCEL_DEPLOYMENT_ID", "dpl_test");
      vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204 })));
      const checked: string[] = [];

      const meterNamed = (provider: string): SandboxUsageMeter => ({
        ...FREE_METER,
        check: (sandboxName) =>
          Effect.sync(() => {
            checked.push(`${provider}:${sandboxName}`);

            return { records: [] };
          }),
      });

      const consumer = yield* Effect.context<UsageQueueServices>().pipe(
        Effect.map(sandboxUsageChecksHandler),
        Effect.provideService(
          SandboxUsageMeters,
          new Map(
            [SANDBOX_PROVIDER.VERCEL, BYO].map((provider) => [provider, meterNamed(provider)]),
          ),
        ),
      );

      for (const message of [{ sandboxName: "old" }, { sandboxName: "new", provider: BYO }]) {
        const response = yield* Effect.promise(() => consumer(queueDelivery(message)));
        assert.equal(response.status, 200);
      }

      assert.deepEqual(checked, ["vercel:old", "byo:new"]);
    }),
  );
});
