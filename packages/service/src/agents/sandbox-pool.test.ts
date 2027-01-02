import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  baseSnapshotBuilt,
  baseSnapshotExpired,
  claimBaseSnapshotBuild,
} from "@repo/database/models/base-snapshots";
import { forgetWorkspaceSeed, recordWorkspaceSeed } from "@repo/database/models/workspace-seeds";
import {
  agentSessionSandboxTable,
  sandboxOwnerTable,
  sandboxPoolTable,
  sandboxReleaseTombstoneTable,
} from "@repo/database/schemas";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import {
  isStartLimited,
  SANDBOX_IDS,
  SandboxRegistry,
  type SandboxRegistryService,
  standingEnvSandbox,
} from "@repo/sandbox";
import {
  MEMORY_CALL,
  type MemorySandbox,
  type MemorySandboxHooks,
  memorySandbox,
} from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { asc, eq } from "drizzle-orm";
import { ConfigProvider, DateTime, Duration, Effect, Logger } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { keptAfterResponse } from "../http/after-response.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { openAgentSandbox, SANDBOX_ENV } from "./agent-sandbox-open.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { claimPooledSandbox, reconcileSandboxPool } from "./sandbox-pool.js";

const PRODUCTION = { VERCEL_ENV: "production" };

const PREVIEW = { VERCEL_ENV: "preview" };

let pools = 0;

const pooling = (
  hooks: MemorySandboxHooks = {},
  config: NonNullable<Parameters<typeof memorySandbox>[1]> = {},
) => {
  pools += 1;

  const memory = memorySandbox(
    { pauses: true, fixedLifetime: true, ...hooks },
    { ids: SANDBOX_IDS.OPAQUE, pausedSavedAfter: Duration.minutes(30), ...config },
  );

  const api = { ...memory.service, namespace: `pool${pools}-` };

  const registry: SandboxRegistryService = {
    ...memory.registry,
    cloud: () => Effect.succeed(api),
    open: () => Effect.succeed(api),
  };

  return { ...memory, api, registry, snapshotId: `snap_${pools}` };
};

type Pool = ReturnType<typeof pooling>;

const deployedAs = (environment: Record<string, string>) =>
  Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(environment)));

const cold = ({ api, snapshotId }: Pool, label: string) =>
  api.create({ label, from: { snapshotId }, tags: {}, env: {} });

const opened = (pool: Pool, label: string, environment: Record<string, string> = PRODUCTION) =>
  Effect.map(
    claimPooledSandbox(pool.api, pool.snapshotId, cold(pool, label)).pipe(deployedAs(environment)),
    ({ name }) => name,
  );

const swept = ({ registry }: Pool, size = "3") =>
  reconcileSandboxPool().pipe(
    Effect.provideService(SandboxRegistry, registry),
    Effect.provideService(AgentImage, fixtureAgentImage()),
    deployedAs({ ...PRODUCTION, SANDBOX_POOL_SIZE: size }),
  );

const rowsOf = ({ api }: Pool) =>
  Database.use((db) =>
    db
      .select({
        snapshotId: sandboxPoolTable.snapshotId,
        sandboxName: sandboxPoolTable.sandboxName,
      })
      .from(sandboxPoolTable)
      .where(eq(sandboxPoolTable.namespace, api.namespace))
      .orderBy(asc(sandboxPoolTable.createdAt)),
  );

const baseReady = ({ api, snapshotId }: Pool) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    const key = {
      provider: api.provider,
      namespace: api.namespace,
      provisionHash: "fixture",
      vcpus: api.defaultVcpus,
    };

    yield* claimBaseSnapshotBuild(key, now, now);
    yield* baseSnapshotBuilt(key, now, now, snapshotId);
  });

const statusOf = ({ state }: MemorySandbox, name: string | null | undefined) =>
  state.sandboxes.get(name ?? "")?.status;

it.layer(getTestDB())("a pool of paused sandboxes", (it) => {
  it.effect("a claim resumes the paused box once and pauses another in its place", () =>
    Effect.gen(function* () {
      const pool = pooling();
      expect(yield* opened(pool, "first")).toBe("first");
      const [ready] = yield* rowsOf(pool);
      expect(statusOf(pool, ready?.sandboxName)).toBe("stopped");

      expect(yield* opened(pool, "second")).toBe(ready?.sandboxName);
      expect(statusOf(pool, ready?.sandboxName)).toBe("running");
      const next = yield* rowsOf(pool);
      expect(next).toHaveLength(1);
      expect(next[0]?.sandboxName).not.toBe(ready?.sandboxName);
    }),
  );

  it.effect("concurrent opens never share a pooled box", () =>
    Effect.gen(function* () {
      const pool = pooling();
      yield* opened(pool, "warm");
      const [ready] = yield* rowsOf(pool);
      const deferred = keptAfterResponse();

      const names = yield* Effect.all(
        ["a", "b", "c"].map((label) => opened(pool, label)),
        { concurrency: "unbounded" },
      ).pipe(Effect.provide(deferred.layer));

      expect(new Set(names).size).toBe(3);
      expect(names.filter((name) => name === ready?.sandboxName)).toHaveLength(1);
    }),
  );

  it.effect("a pooled box that does not resume is deleted and the open creates its own", () =>
    Effect.gen(function* () {
      const pool = pooling({
        refuse: (call) =>
          call === MEMORY_CALL.RESUME ? { status: 500, message: "no host" } : undefined,
      });

      yield* opened(pool, "warm");
      const [ready] = yield* rowsOf(pool);

      expect(yield* opened(pool, "own")).toBe("own");
      expect(pool.state.deleted).toEqual([ready?.sandboxName]);
    }),
  );

  it.effect("a rate-limited resume keeps the pooled box and starts no other", () =>
    Effect.gen(function* () {
      let limited = false;

      const pool = pooling({
        refuse: (call) =>
          limited && (call === MEMORY_CALL.RESUME || call === MEMORY_CALL.CREATE)
            ? { status: 429, message: "the start limit is reached", retryAfterSeconds: 31 }
            : undefined,
      });

      yield* opened(pool, "warm");
      const ready = yield* rowsOf(pool);
      const made = pool.state.made.length;
      limited = true;

      const failure = yield* Effect.flip(opened(pool, "own"));
      expect(isStartLimited(failure) && failure.retryAfterSeconds).toBe(31);
      expect(pool.state.deleted).toEqual([]);
      expect(pool.state.made).toHaveLength(made);
      expect(yield* rowsOf(pool)).toEqual(ready);

      limited = false;
      expect(yield* opened(pool, "own")).toBe(ready[0]?.sandboxName);
    }),
  );

  it.effect("a pooled box whose delete is refused is left to the release sweep", () =>
    Effect.gen(function* () {
      const pool = pooling({
        refuse: (call) =>
          call === MEMORY_CALL.RESUME || call === MEMORY_CALL.DESTROY
            ? { status: 500, message: "no host" }
            : undefined,
      });

      yield* opened(pool, "warm");
      const [ready] = yield* rowsOf(pool);
      expect(yield* opened(pool, "own")).toBe("own");

      const left = yield* Database.use((db) =>
        db
          .select({ instanceId: sandboxReleaseTombstoneTable.instanceId })
          .from(sandboxReleaseTombstoneTable)
          .where(eq(sandboxReleaseTombstoneTable.namespace, pool.api.namespace)),
      );

      expect(left).toEqual([{ instanceId: ready?.sandboxName }]);
    }),
  );

  it.effect("a refill whose create fails leaves no row holding the pool's place", () =>
    Effect.gen(function* () {
      const pool = pooling({
        refuse: (call, name) =>
          call === MEMORY_CALL.CREATE && name.startsWith("sandbox-pool-")
            ? { status: 500, message: "no host" }
            : undefined,
      });

      const deferred = keptAfterResponse();
      expect(yield* opened(pool, "own").pipe(Effect.provide(deferred.layer))).toBe("own");
      yield* deferred.run;
      expect(yield* rowsOf(pool)).toEqual([]);
    }),
  );

  it.effect.each([
    { where: "a Preview", environment: PREVIEW },
    { where: "a production sized 0", environment: { ...PRODUCTION, SANDBOX_POOL_SIZE: "0" } },
  ])("$where keeps no pool", ({ environment }) =>
    Effect.gen(function* () {
      const pool = pooling();
      expect(yield* opened(pool, "own", environment)).toBe("own");
      expect(yield* rowsOf(pool)).toEqual([]);
      expect(pool.state.made).toHaveLength(1);
    }),
  );

  it.effect.each([
    { which: "cannot pause", hooks: { pauses: false }, config: {} },
    { which: "keeps no snapshots", hooks: { keepsNoSnapshots: true }, config: {} },
    {
      which: "does not hold a paused box without an end",
      hooks: {},
      config: { pausedSavedAfter: undefined },
    },
  ])("a provider that $which keeps no pool", ({ hooks, config }) =>
    Effect.gen(function* () {
      const pool = pooling(hooks, config);
      yield* baseReady(pool);
      const own = pool.api.create({ label: "own", from: { blank: true }, tags: {}, env: {} });

      const { name } = yield* claimPooledSandbox(pool.api, pool.snapshotId, own).pipe(
        deployedAs(PRODUCTION),
      );

      expect(name).toBe("own");
      expect(yield* swept(pool)).toBe(0);
      expect(yield* rowsOf(pool)).toEqual([]);
      expect(pool.state.made).toHaveLength(1);
    }),
  );

  it.effect("the reconcile fills the pool of every provider that can keep one", () =>
    Effect.gen(function* () {
      const first = pooling();
      const second = pooling({}, { name: SANDBOX_PROVIDER.SAIL });
      const without = pooling({ pauses: false }, { name: SANDBOX_PROVIDER.HOST });
      const each = [first, second, without];
      yield* Effect.forEach(each, baseReady);
      const apis = new Map(each.map(({ api }) => [api.provider, api]));

      const registry: SandboxRegistryService = {
        ...first.registry,
        cloudProviders: [SANDBOX_PROVIDER.VERCEL, SANDBOX_PROVIDER.SAIL, SANDBOX_PROVIDER.HOST],
        cloud: (provider) => Effect.succeed(apis.get(provider) ?? first.api),
      };

      yield* swept({ ...first, registry });

      const rows = yield* Effect.forEach(each, rowsOf);
      expect(rows.map((kept) => kept.length)).toEqual([3, 3, 0]);
    }),
  );

  it.effect("a Preview sized 1 keeps one", () =>
    Effect.gen(function* () {
      const pool = pooling();
      yield* opened(pool, "own", { ...PREVIEW, SANDBOX_POOL_SIZE: "1" });
      expect(yield* rowsOf(pool)).toHaveLength(1);
    }),
  );

  it.effect(
    "the reconcile drops a build gone stale and a box of an older base, and fills the current pool",
    () =>
      Effect.gen(function* () {
        const pool = pooling();
        yield* baseReady(pool);
        const old = yield* cold(pool, "old");
        const row = { provider: pool.api.provider, namespace: pool.api.namespace };
        const createdAt = yield* DateTime.nowAsDate;

        yield* Database.use((db) =>
          db.insert(sandboxPoolTable).values([
            { ...row, snapshotId: "snap_older", sandboxName: old.name, createdAt },
            { ...row, snapshotId: pool.snapshotId, createdAt },
          ]),
        );
        yield* TestClock.adjust(Duration.minutes(4));

        expect(yield* swept(pool)).toBe(2);
        expect(pool.state.deleted).toEqual([old.name]);
        const rows = yield* rowsOf(pool);
        expect(rows.map(({ snapshotId }) => snapshotId)).toEqual(Array(3).fill(pool.snapshotId));
        expect(rows.map(({ sandboxName }) => statusOf(pool, sandboxName))).toEqual(
          Array(3).fill("stopped"),
        );

        expect(yield* swept(pool)).toBe(0);
        expect(yield* rowsOf(pool)).toEqual(rows);
      }),
  );

  const seededBox = (pool: Pool, seed: string) =>
    Effect.gen(function* () {
      const { provider, namespace } = pool.api;
      const workspaceId = yield* openWorkspace(yield* openAccount);
      const builtAt = yield* DateTime.nowAsDate;

      const recorded = (snapshotId: string) =>
        recordWorkspaceSeed(workspaceId, {
          provider,
          namespace,
          baseSnapshotId: pool.snapshotId,
          snapshotId,
          builtAt,
        });

      yield* recorded(seed);
      const box = yield* cold({ ...pool, snapshotId: seed }, `box of ${seed}`);
      yield* pool.api.pause(box);
      yield* Database.use((db) =>
        db.insert(sandboxPoolTable).values({
          provider,
          namespace,
          snapshotId: seed,
          sandboxName: box.name,
          createdAt: builtAt,
        }),
      );

      return { name: box.name, workspaceId, recorded };
    });

  const seededNames = (pool: Pool) =>
    Effect.map(rowsOf(pool), (rows) =>
      rows.filter((row) => row.snapshotId !== pool.snapshotId).map((row) => row.sandboxName),
    );

  it.effect(
    "the reconcile keeps a box of a workspace's current seed for four hours, starting nothing for it",
    () =>
      Effect.gen(function* () {
        const pool = pooling();
        yield* baseReady(pool);
        yield* swept(pool);
        const { name } = yield* seededBox(pool, "seed_kept");
        const made = pool.state.made.length;

        expect(yield* swept(pool)).toBe(0);
        expect(yield* seededNames(pool)).toEqual([name]);
        expect(pool.state.made).toHaveLength(made);

        yield* TestClock.adjust(Duration.minutes(241));
        expect(yield* swept(pool)).toBe(1);
        expect(pool.state.deleted).toEqual([name]);
        expect(pool.state.made).toHaveLength(made);
      }),
  );

  it.effect.each([{ how: "replaced" }, { how: "forgotten" }])(
    "the reconcile drops a box whose seed is $how and keeps another workspace's",
    ({ how }) =>
      Effect.gen(function* () {
        const pool = pooling();
        yield* baseReady(pool);
        const gone = yield* seededBox(pool, "seed_gone");
        const other = yield* seededBox(pool, "seed_other");

        yield* how === "replaced"
          ? gone.recorded("seed_next")
          : forgetWorkspaceSeed(gone.workspaceId, "seed_gone");

        expect(yield* swept(pool)).toBe(1);
        expect(pool.state.deleted).toEqual([gone.name]);
        expect(yield* seededNames(pool)).toEqual([other.name]);
      }),
  );

  it.effect("a box claimed as its seed is replaced is never deleted by the reconcile", () =>
    Effect.gen(function* () {
      const pool = pooling();
      yield* baseReady(pool);
      const { name, recorded } = yield* seededBox(pool, "seed_claimed");
      yield* recorded("seed_next");
      const deferred = keptAfterResponse();

      const [claimed] = yield* Effect.all(
        [opened({ ...pool, snapshotId: "seed_claimed" }, "own"), swept(pool)],
        { concurrency: "unbounded" },
      ).pipe(Effect.provide(deferred.layer));

      expect(statusOf(pool, claimed)).toBe("running");
      expect([claimed, ...pool.state.deleted].filter((each) => each === name)).toHaveLength(1);
      expect(yield* seededNames(pool)).toEqual([]);
    }),
  );

  const crashedFill = (pool: Pool, snapshotId: string) =>
    Effect.flatMap(DateTime.nowAsDate, (createdAt) =>
      Database.use((db) =>
        db.insert(sandboxPoolTable).values({
          provider: pool.api.provider,
          namespace: pool.api.namespace,
          snapshotId,
          createdAt,
        }),
      ),
    );

  it.effect.each([
    { when: "the base pool's size is 0", size: "0", ready: true },
    { when: "no base is ready", size: "3", ready: false },
  ])(
    "while $when the reconcile still drops stale seeded boxes and stuck places, and starts none",
    ({ size, ready }) =>
      Effect.gen(function* () {
        const pool = pooling();
        yield* baseReady(pool);
        yield* swept(pool);
        const bases = yield* rowsOf(pool);
        const old = yield* seededBox(pool, "seed_old");
        yield* crashedFill(pool, "seed_stuck");
        yield* TestClock.adjust(Duration.minutes(241));
        const replaced = yield* seededBox(pool, "seed_replaced");
        yield* replaced.recorded("seed_next");
        const current = yield* seededBox(pool, "seed_current");
        const { provider, namespace } = pool.api;

        if (!ready) {
          const now = yield* DateTime.nowAsDate;
          yield* baseSnapshotExpired({ provider, namespace }, pool.snapshotId, now);
        }

        const made = pool.state.made.length;
        expect(yield* swept(pool, size)).toBe(3);
        expect(new Set(pool.state.deleted)).toEqual(new Set([old.name, replaced.name]));
        expect(yield* seededNames(pool)).toEqual([current.name]);
        expect(yield* rowsOf(pool)).toEqual(expect.arrayContaining(bases));
        expect(pool.state.made).toHaveLength(made);
      }),
  );

  const launchable = () => pooling({ idOf: (label) => `m_${label}` });

  const SEEDED = { ...PRODUCTION, SANDBOX_SEEDED_POOL_SIZE: "1" };

  const launched = (
    pool: Pool,
    snapshotId: string,
    environment: Record<string, string> = SEEDED,
    seeded = true,
  ) =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const workspaceId = yield* openWorkspace(userId);
      const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
      const sessionId = `wrun_${randomUUID()}`;

      const { sandbox, created } = yield* openAgentSandbox({
        sessionId,
        agentId,
        tags: {},
        vcpus: undefined,
        provider: undefined,
        snapshot: { snapshotId },
        ...(seeded ? { seeded: true } : undefined),
      }).pipe(
        Effect.provideService(SandboxRegistry, pool.registry),
        Effect.provideService(AgentImage, fixtureAgentImage()),
        deployedAs(environment),
      );

      return { name: sandbox.name, created, workspaceId, agentId, sessionId };
    });

  const ownersOf = (sandboxName: string | null | undefined) =>
    Database.use((db) =>
      db
        .select({
          organizationId: sandboxOwnerTable.organizationId,
          agentId: sandboxOwnerTable.agentId,
        })
        .from(sandboxOwnerTable)
        .where(eq(sandboxOwnerTable.sandboxName, sandboxName ?? "")),
    );

  const recordOf = (sessionId: string) =>
    Database.use((db) =>
      db
        .select()
        .from(agentSessionSandboxTable)
        .where(eq(agentSessionSandboxTable.sessionId, sessionId)),
    );

  it.effect(
    "a launch claims a box of its own seed alone, untouched and charged to no one until then",
    () =>
      Effect.gen(function* () {
        const pool = launchable();
        yield* launched(pool, "seed_one");
        const [ready] = yield* rowsOf(pool);
        const name = ready?.sandboxName;
        expect(ready?.snapshotId).toBe("seed_one");
        expect(yield* ownersOf(name)).toEqual([]);

        const touched = [...pool.state.commands, ...pool.state.files];
        expect(touched.filter((each) => each.name === name)).toEqual([]);

        expect((yield* launched(pool, "seed_two")).name).not.toBe(name);
        expect((yield* launched(pool, "seed_one", SEEDED, false)).name).not.toBe(name);

        const claims = yield* Effect.all([launched(pool, "seed_one"), launched(pool, "seed_one")], {
          concurrency: "unbounded",
        });

        expect(claims.filter((claim) => claim.name === name)).toHaveLength(1);
      }),
  );

  it.effect("a seeded launch asks no pool while its size is unset, whatever the base pool's", () =>
    Effect.gen(function* () {
      const pool = launchable();
      const pooled = yield* launched(pool, "seed_off");
      expect(pooled.created).toBe(true);
      const kept = yield* rowsOf(pool);
      const logged: unknown[] = [];

      const { name, created } = yield* launched(pool, "seed_off", {
        ...PRODUCTION,
        SANDBOX_POOL_SIZE: "3",
      }).pipe(
        Effect.provide(
          Logger.layer([Logger.make(({ message }) => void logged.push([message].flat()[0]))]),
        ),
      );

      expect(created).toBe(true);
      expect(name).not.toBe(kept[0]?.sandboxName);
      expect(yield* rowsOf(pool)).toEqual(kept);
      expect(pool.state.resumed).toEqual([]);
      expect(logged).not.toContain("a sandbox pool was asked");
    }),
  );

  it.effect("a claimed seeded box is recorded, run and kept like one made for the launch", () =>
    Effect.gen(function* () {
      const pool = launchable();
      const made = yield* launched(pool, "seed_same");
      const [ready] = yield* rowsOf(pool);
      const claimed = yield* launched(pool, "seed_same");
      expect(claimed.name).toBe(ready?.sandboxName);

      const seen = Effect.fnUntraced(function* (launch: typeof made) {
        const [record] = yield* recordOf(launch.sessionId);
        const box = pool.state.sandboxes.get(launch.name);
        const api = standingEnvSandbox(pool.api, SANDBOX_ENV);
        yield* api.run(launch.name, { command: "env", args: [] });

        return {
          created: launch.created,
          owners: (yield* ownersOf(launch.name)).map((owner) => ({
            workspace: owner.organizationId === launch.workspaceId,
            agent: owner.agentId === launch.agentId,
          })),
          record: {
            ...record,
            sessionId: record?.sessionId === launch.sessionId,
            agentId: record?.agentId === launch.agentId,
            instanceId: record?.instanceId === launch.name,
          },
          from: box?.from,
          vcpus: box?.vcpus,
          status: box?.status,
          ends: Number.isFinite(box?.expiresAt),
          env: pool.state.commands.at(-1)?.ask.env,
        };
      });

      const own = yield* seen(made);
      expect(own.owners).toEqual([{ workspace: true, agent: true }]);
      expect(own.record.instanceId).toBe(true);
      expect(own.env).toEqual(SANDBOX_ENV);
      expect(yield* seen(claimed)).toEqual(own);
    }),
  );
});
