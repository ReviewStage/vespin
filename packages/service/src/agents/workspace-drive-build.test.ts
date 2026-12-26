import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  workspaceDriveFailures,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { setWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import { workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { agentTable } from "@repo/database/schemas/agent";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAgentConversation,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import {
  ImageNotReady,
  SANDBOX_LEASE_TTL,
  SandboxCredentialRefused,
  SandboxRegistry,
  SandboxUnavailable,
  sandboxRegistry,
} from "@repo/sandbox";
import {
  MEMORY_CALL,
  MEMORY_PROVIDER,
  type MemorySandboxHooks,
  memorySandbox,
  memorySandboxEntry,
} from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, type SandboxVcpus, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import {
  Cause,
  Clock,
  Duration,
  Effect,
  ErrorReporter,
  Exit,
  Fiber,
  Layer,
  Logger,
  Option,
  Predicate,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HostedEnvironment } from "../environment.js";
import { FIXTURE_BASE_SNAPSHOT, fixtureAgentImage } from "../testing/agent-image-fake.js";
import { agentUserAsk } from "../testing/agent-user-command.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { AgentImage, type AgentSnapshotSource } from "./coder-host/agent-image.js";
import { seedStanding } from "./workspace-drive.js";
import {
  driveBuildClosed,
  driveBuildOpened,
  driveRoundPolled,
  driveRoundStarted,
  driveStepTried,
} from "./workspace-drive-build.js";
import { DRIVE_BASE_MISSING } from "./workspace-drive-build-vocabulary.js";

const EPOCH = new Date(0);

const VCPUS = { TWO: 2, FOUR: 4, EIGHT: 8 } as const satisfies Record<string, SandboxVcpus>;

const RELAY = "acme/relay";

const MONOLITH = "acme/monolith";

const IMAGE = Layer.succeed(AgentImage, fixtureAgentImage());

const DEPLOYED = Layer.succeed(HostedEnvironment, {
  ...noHostedEnvironment,
  deploymentOrigin: "https://app.test",
});

const PRODUCTION_HOME = { provider: MEMORY_PROVIDER, namespace: "" };

function ownInstallation(): InstallationFixture {
  const id = randomInt(100_000, 1_000_000_000);

  return {
    id,
    login: "Acme",
    accountId: id + 1,
    repositories: [
      { owner: "Acme", name: "Relay" },
      { owner: "Acme", name: "Monolith" },
    ],
  };
}

const openOwnedConnectedWorkspace = (installation: InstallationFixture) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(userId);
    yield* connectWorkspaceGitHub(workspaceId, installation);

    return yield* workspaceDb(userId, workspaceId, WORKSPACE_ROLE.OWNER);
  });

const openConnectedWorkspace = (installation: InstallationFixture) =>
  Effect.map(openOwnedConnectedWorkspace(installation), ({ workspace }) => workspace.id);

function printed(outcomes: readonly string[], state: string): string {
  return `${outcomes.map((outcome) => `${outcome}\0`).join("")}${state}`;
}

const BASE_OF_VCPUS = new Map<number, string>([
  [VCPUS.TWO, "snap_base_two"],
  [VCPUS.FOUR, "snap_base_four"],
  [VCPUS.EIGHT, "snap_base_eight"],
]);

function baseOf(vcpus: number | undefined): AgentSnapshotSource {
  const snapshotId = BASE_OF_VCPUS.get(vcpus ?? VCPUS.TWO);
  assert.ok(snapshotId !== undefined);

  return { snapshotId };
}

const SIZED_IMAGE = Layer.succeed(AgentImage, {
  ...fixtureAgentImage(),
  base: (vcpus) => Effect.succeed(baseOf(vcpus)),
  fromBase: (vcpus) => (create) => create(baseOf(vcpus)),
});

const CLEAR_REFUSED = { UNELEVATED: "unelevated", ALWAYS: "always" } as const;

type ClearRefused = (typeof CLEAR_REFUSED)[keyof typeof CLEAR_REFUSED];

function clearsCopies(args: readonly string[]): boolean {
  return args.some((arg) => arg.includes("pkill -KILL"));
}

function copyingSandbox(
  installation: InstallationFixture,
  reads: string[],
  sized: { readonly restoreKeepsSize: boolean; readonly image: typeof IMAGE } = {
    restoreKeepsSize: false,
    image: IMAGE,
  },
  clearRefused?: ClearRefused,
) {
  const pruned: string[] = [];

  const sandbox = memorySandbox({
    restoreKeepsSize: sized.restoreKeepsSize,
    run: (command) => {
      if (command.ask.args[2] === "progress") {
        return { exitCode: 0, stdout: reads.shift() ?? "", stderr: "" };
      }

      const asAgent = agentUserAsk(command.ask);

      if ((asAgent ?? command.ask).command === "rm") {
        if (asAgent === undefined)
          return { exitCode: 1, stdout: "", stderr: "rm: Permission denied" };
        pruned.push(...asAgent.args.slice(2));
      }

      const refused =
        clearRefused === CLEAR_REFUSED.ALWAYS ||
        (clearRefused === CLEAR_REFUSED.UNELEVATED && command.ask.command !== "sudo");

      return refused && clearsCopies(command.ask.args)
        ? { exitCode: 1, stdout: "", stderr: "rm: Permission denied" }
        : undefined;
    },
  });

  return {
    sandbox,
    pruned,
    services: Layer.mergeAll(
      sandbox.layer,
      githubReaching([installation]).layer,
      sized.image,
      DEPLOYED,
    ),
  };
}

const LIVE_PICKUP = { machine: AGENT_MACHINE.VERCEL, pickupLeftMs: TURN_DEADLINE.PICKUP_MS };

const turnQueued = (
  userId: string,
  workspaceId: string,
  { machine, pickupLeftMs }: { readonly machine: AgentMachineKind; readonly pickupLeftMs: number },
) =>
  Effect.gen(function* () {
    const conversationId = yield* openAgentConversation(userId, workspaceId);
    const now = yield* Clock.currentTimeMillis;
    const db = yield* Database;
    yield* db
      .update(agentTable)
      .set({ machine })
      .where(eq(agentTable.conversationId, conversationId));
    yield* db.insert(turns).values({
      userId,
      conversationId,
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.QUEUED,
      leaseUntil: new Date(now + pickupLeftMs),
    });
  });

const builderOpened = (
  workspaceId: string,
  services: ReturnType<typeof copyingSandbox>["services"],
) =>
  Effect.gen(function* () {
    const opened = yield* driveBuildOpened(
      workspaceId,
      MEMORY_PROVIDER,
      DRIVE_BASE_MISSING.WAIT,
    ).pipe(Effect.provide(services));

    assert.ok(opened !== null && !("waitingForBase" in opened));

    return opened;
  });

const fourVcpuSeedSealed = Effect.gen(function* () {
  const installation = ownInstallation();
  const owned = yield* openOwnedConnectedWorkspace(installation);
  const workspaceId = owned.workspace.id;
  yield* setWorkspaceSandboxVcpus(owned, VCPUS.FOUR, EPOCH);

  const { sandbox, services } = copyingSandbox(
    installation,
    [printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nlanded\n`], "done")],
    { restoreKeepsSize: true, image: SIZED_IMAGE },
  );

  const builder = yield* builderOpened(workspaceId, services);
  const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
  assert.ok(round !== null);
  const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
  yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, { builder, landed: polled.landed }).pipe(
    Effect.provide(services),
  );

  return { owned, workspaceId, sandbox, services, builder };
});

const SECOND_HOME = { provider: SANDBOX_PROVIDER.HOST, namespace: "" };

const twoProviderServices = (
  installation: InstallationFixture,
  ownReads: string[],
  secondReads: string[],
) => {
  const own = copyingSandbox(installation, ownReads);
  const second = copyingSandbox(installation, secondReads);

  const registry = sandboxRegistry(
    [
      memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, own.sandbox, true),
      memorySandboxEntry(SANDBOX_PROVIDER.HOST, second.sandbox, true),
    ],
    { deploymentDefault: SANDBOX_PROVIDER.VERCEL, unextendedCap: Duration.hours(5) },
  );

  return Layer.mergeAll(
    own.services,
    second.sandbox.layer,
    Layer.effect(SandboxRegistry, registry),
  );
};

const builtOn = (
  workspaceId: string,
  provider: typeof SANDBOX_PROVIDER.VERCEL | typeof SANDBOX_PROVIDER.HOST,
  services: ReturnType<typeof twoProviderServices>,
) =>
  Effect.gen(function* () {
    const builder = yield* driveBuildOpened(workspaceId, provider, DRIVE_BASE_MISSING.WAIT).pipe(
      Effect.provide(services),
    );

    if (builder === null) return null;
    assert.ok(!("waitingForBase" in builder));
    const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));

    if (round === null) return null;
    const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
    yield* driveBuildClosed(workspaceId, provider, { builder, landed: polled.landed }).pipe(
      Effect.provide(services),
    );

    return round.copies.map((copy) => copy.folder).sort();
  });

const sizeStoreUnreadable = <A, E, R>(use: Effect.Effect<A, E, R>) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    Effect.acquireUseRelease(
      sql`ALTER TABLE workspace_sandbox_size RENAME TO workspace_sandbox_size_unreadable`,
      () => use,
      () =>
        Effect.orDie(
          sql`ALTER TABLE workspace_sandbox_size_unreadable RENAME TO workspace_sandbox_size`,
        ),
    ),
  );

it.layer(getTestDB())("a workspace seed's build", (it) => {
  it.effect(
    "a workspace's stored size builds its seed from that size's base, where a restore keeps its snapshot's size, and a new size stops matching it",
    () =>
      Effect.gen(function* () {
        const { owned, workspaceId, sandbox, services, builder } = yield* fourVcpuSeedSealed;

        const seed = Option.getOrThrow(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME));
        assert.deepEqual(sandbox.state.made.find((each) => each.name === builder.name)?.from, {
          snapshotId: "snap_base_four",
        });
        assert.equal(seed.baseSnapshotId, "snap_base_four");

        const standing = yield* seedStanding(workspaceId).pipe(Effect.provide(services));
        assert.equal(standing.seed?.snapshotId, seed.snapshotId);

        yield* setWorkspaceSandboxVcpus(owned, VCPUS.EIGHT, EPOCH);
        const resized = yield* seedStanding(workspaceId).pipe(Effect.provide(services));
        assert.equal(resized.seed, undefined);
      }),
  );

  it.effect(
    "two providers' builds in one workspace each compare against their own repositories, so neither rebuilds or loses what the other's seed holds",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const services = twoProviderServices(
          installation,
          [printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nlanded\n`], "done")],
          [printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nfailed\nfatal: early EOF\n`], "done")],
        );

        const own = yield* builtOn(workspaceId, SANDBOX_PROVIDER.VERCEL, services);
        const second = yield* builtOn(workspaceId, SANDBOX_PROVIDER.HOST, services);
        const ownAgain = yield* builtOn(workspaceId, SANDBOX_PROVIDER.VERCEL, services);

        assert.deepEqual([own, second, ownAgain], [[MONOLITH, RELAY], [MONOLITH, RELAY], null]);
        assert.deepEqual(
          [
            yield* workspaceDriveRepositories(workspaceId, PRODUCTION_HOME),
            yield* workspaceDriveRepositories(workspaceId, SECOND_HOME),
            yield* workspaceDriveFailures(workspaceId, PRODUCTION_HOME, EPOCH),
          ],
          [[MONOLITH, RELAY], [RELAY], []],
        );
      }),
  );

  it.effect(
    "a build whose workspace size cannot be read fails, opening no builder and keeping the seed that stands",
    () =>
      Effect.gen(function* () {
        const { workspaceId, sandbox, services } = yield* fourVcpuSeedSealed;
        const seed = Option.getOrThrow(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME));
        const made = sandbox.state.made.map((each) => each.from);

        const opened = yield* sizeStoreUnreadable(
          Effect.exit(
            driveBuildOpened(workspaceId, MEMORY_PROVIDER, DRIVE_BASE_MISSING.WAIT).pipe(
              Effect.provide(services),
            ),
          ),
        );

        assert.deepEqual(
          sandbox.state.made.map((each) => each.from),
          made,
        );
        assert.ok(Exit.isFailure(opened));
        assert.deepEqual(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME), Option.some(seed));
      }),
  );

  it.effect(
    "a round copies each repository the seed misses, records each failure a poll reads with git's words, and closing seals what landed as the seed",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { sandbox, services } = copyingSandbox(installation, [
          printed([`${RELAY}\nlanded\n`], ""),
          printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nfailed\nfatal: early EOF\n`], "done"),
        ]);

        const { reported, recorder } = brokenReports();
        const logged: { readonly level: string; readonly words: string }[] = [];

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push({
              level: options.logLevel,
              words: [options.message].flat().map(String).join(" "),
            });
          }),
        ]);

        const observed = Layer.mergeAll(services, logger);
        const builder = yield* builderOpened(workspaceId, observed);
        const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(observed));
        assert.ok(round !== null);
        assert.deepEqual(round.copies.map((copy) => copy.folder).sort(), [MONOLITH, RELAY]);

        const first = yield* driveRoundPolled(builder, round).pipe(
          Effect.provide(observed),
          Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
        );

        const second = yield* driveRoundPolled(builder, first).pipe(
          Effect.provide(observed),
          Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
        );

        assert.deepEqual([first.done, second.done], [false, true]);
        assert.deepEqual(yield* workspaceDriveRepositories(workspaceId, PRODUCTION_HOME), []);
        assert.deepEqual(yield* workspaceDriveFailures(workspaceId, PRODUCTION_HOME, EPOCH), [
          { repository: MONOLITH, failure: "fatal: early EOF" },
        ]);
        expect(reported).toEqual([]);
        expect(
          logged.some(
            (each) =>
              each.level === "Warn" &&
              each.words.includes(MONOLITH) &&
              each.words.includes("fatal: early EOF"),
          ),
        ).toBe(true);

        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder,
          landed: second.landed,
        }).pipe(Effect.provide(services));

        const [snapshot] = sandbox.state.snapshots;
        assert.ok(snapshot !== undefined);
        assert.deepEqual(yield* workspaceDriveRepositories(workspaceId, PRODUCTION_HOME), [RELAY]);
        assert.deepEqual(
          Option.map(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME), (seed) => [
            seed.snapshotId,
            seed.baseSnapshotId,
          ]),
          Option.some([snapshot.id, FIXTURE_BASE_SNAPSHOT]),
        );
        assert.ok(sandbox.state.deleted.includes(builder.name));
        assert.ok(!sandbox.state.goneSnapshots.has(snapshot.id));
      }),
  );

  it.effect(
    "a build seals what landed on a builder whose own user cannot remove the agent user's copies",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { sandbox, services } = copyingSandbox(
          installation,
          [printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nlanded\n`], "done")],
          undefined,
          CLEAR_REFUSED.UNELEVATED,
        );

        const builder = yield* builderOpened(workspaceId, services);
        const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
        assert.ok(round !== null);
        const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder,
          landed: polled.landed,
        }).pipe(Effect.provide(services));

        expect({
          logCleared: sandbox.state.commands.some(({ ask }) =>
            ask.args.includes("sudo-log-cleared"),
          ),
          sealed: Option.map(
            yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME),
            (seed) => seed.snapshotId,
          ),
          held: [...(yield* workspaceDriveRepositories(workspaceId, PRODUCTION_HOME))].sort(),
        }).toEqual({
          logCleared: true,
          sealed: Option.some(sandbox.state.snapshots[0]?.id),
          held: [MONOLITH, RELAY],
        });
      }),
  );

  it.effect("a build whose seed could not be sealed reports why, in the failure's words", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);
      const { reported, recorder } = brokenReports();

      const { services } = copyingSandbox(
        installation,
        [printed([`${RELAY}\nlanded\n`], "done")],
        undefined,
        CLEAR_REFUSED.ALWAYS,
      );

      const builder = yield* builderOpened(workspaceId, services);
      const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
      assert.ok(round !== null);
      const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
      yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
        builder,
        landed: polled.landed,
      }).pipe(
        Effect.provide(services),
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
      );

      const refused = new SandboxUnavailable({
        detail: "the copies' credentials were not cleared",
      });

      expect(reported).toContainEqual({
        broken: "fill_failed",
        detail: `the build's seed was not snapshotted: SandboxUnavailable: ${refused.message}`,
      });
    }),
  );

  it.effect(
    "the next build opens from the fresh seed, copies only what it misses, and deletes the seed it replaced",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { sandbox, services } = copyingSandbox(installation, [
          printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nfailed\nfatal: early EOF\n`], "done"),
          printed([`${MONOLITH}\nlanded\n`], "done"),
        ]);

        const first = yield* builderOpened(workspaceId, services);
        const firstRound = yield* driveRoundStarted(first, 1, []).pipe(Effect.provide(services));
        assert.ok(firstRound !== null);

        const firstPolled = yield* driveRoundPolled(first, firstRound).pipe(
          Effect.provide(services),
        );

        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder: first,
          landed: firstPolled.landed,
        }).pipe(Effect.provide(services));

        const earlier = Option.getOrThrow(
          yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME),
        ).snapshotId;

        const next = yield* builderOpened(workspaceId, services);
        const nextRound = yield* driveRoundStarted(next, 1, []).pipe(Effect.provide(services));
        assert.ok(nextRound !== null);

        assert.deepEqual(sandbox.state.sandboxes.get(next.name)?.from, { snapshotId: earlier });
        assert.deepEqual(
          nextRound.copies.map((copy) => copy.folder),
          [MONOLITH],
        );

        const nextPolled = yield* driveRoundPolled(next, nextRound).pipe(Effect.provide(services));
        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder: next,
          landed: nextPolled.landed,
        }).pipe(Effect.provide(services));

        assert.deepEqual(yield* workspaceDriveRepositories(workspaceId, PRODUCTION_HOME), [
          MONOLITH,
          RELAY,
        ]);
        assert.notEqual(
          Option.getOrThrow(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME)).snapshotId,
          earlier,
        );
        assert.ok(sandbox.state.goneSnapshots.has(earlier));
      }),
  );

  it.effect(
    "a repository dropped from the workspace is pruned from the seed as the agent user, whose copies the builder's own user cannot remove",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { sandbox, pruned, services } = copyingSandbox(installation, [
          printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nlanded\n`], "done"),
        ]);

        const first = yield* builderOpened(workspaceId, services);
        const round = yield* driveRoundStarted(first, 1, []).pipe(Effect.provide(services));
        assert.ok(round !== null);
        const polled = yield* driveRoundPolled(first, round).pipe(Effect.provide(services));
        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder: first,
          landed: polled.landed,
        }).pipe(Effect.provide(services));

        const relayOnly = { ...installation, repositories: [{ owner: "Acme", name: "Relay" }] };

        const next = yield* Effect.exit(
          driveBuildOpened(workspaceId, MEMORY_PROVIDER, DRIVE_BASE_MISSING.WAIT).pipe(
            Effect.provide(
              Layer.mergeAll(sandbox.layer, githubReaching([relayOnly]).layer, IMAGE, DEPLOYED),
            ),
          ),
        );

        expect({ opened: next._tag, pruned }).toEqual({ opened: "Success", pruned: [MONOLITH] });
      }),
  );

  it.effect("a build whose seed vanished opens from the base and copies every repository", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);

      const { sandbox, services } = copyingSandbox(installation, [
        printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nfailed\nfatal: early EOF\n`], "done"),
      ]);

      const first = yield* builderOpened(workspaceId, services);
      const firstRound = yield* driveRoundStarted(first, 1, []).pipe(Effect.provide(services));
      assert.ok(firstRound !== null);
      const firstPolled = yield* driveRoundPolled(first, firstRound).pipe(Effect.provide(services));
      yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
        builder: first,
        landed: firstPolled.landed,
      }).pipe(Effect.provide(services));

      const vanished = Option.getOrThrow(
        yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME),
      ).snapshotId;

      sandbox.state.goneSnapshots.add(vanished);

      const next = yield* builderOpened(workspaceId, services);
      const nextRound = yield* driveRoundStarted(next, 1, []).pipe(Effect.provide(services));
      assert.ok(nextRound !== null);

      assert.deepEqual(sandbox.state.sandboxes.get(next.name)?.from, {
        snapshotId: FIXTURE_BASE_SNAPSHOT,
      });
      assert.deepEqual(nextRound.copies.map((copy) => copy.folder).sort(), [MONOLITH, RELAY]);
      assert.ok(Option.isNone(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME)));
    }),
  );

  it.effect("a copy whose process died fails each repository it had not copied, saying so", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);

      const { services } = copyingSandbox(installation, [printed([`${RELAY}\nlanded\n`], "dead")]);

      const builder = yield* builderOpened(workspaceId, services);
      const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
      assert.ok(round !== null);

      const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

      assert.deepEqual([polled.done, polled.builderGone], [true, false]);
      assert.deepEqual(polled.landed, [RELAY]);
      assert.deepEqual(yield* workspaceDriveFailures(workspaceId, PRODUCTION_HOME, EPOCH), [
        { repository: MONOLITH, failure: "the copy stopped before it copied the repository" },
      ]);
    }),
  );

  it.effect(
    "a copy that says it is done without saying how a repository went fails that repository, saying so, even when first read past the round limit",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { services } = copyingSandbox(installation, [
          printed([`${RELAY}\nlanded\n`], "done"),
        ]);

        const builder = yield* builderOpened(workspaceId, services);
        const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
        assert.ok(round !== null);
        yield* TestClock.adjust(Duration.hours(7));

        const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

        expect({
          done: polled.done,
          landed: polled.landed,
          failures: yield* workspaceDriveFailures(workspaceId, PRODUCTION_HOME, EPOCH),
        }).toEqual({
          done: true,
          landed: [RELAY],
          failures: [
            {
              repository: MONOLITH,
              failure: "the copy finished without saying how the repository went",
            },
          ],
        });
      }),
  );

  it.effect(
    "a round whose GitHub reads outlast the builder's idle window keeps the builder up until it copies",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);
        const read = Promise.withResolvers<void>();
        const answered = Promise.withResolvers<void>();
        let holding = false;
        const sandbox = memorySandbox();

        const github = githubReaching([installation], undefined, undefined, async (sent) => {
          if (!holding || !sent.url.endsWith("/repos/Acme/Relay")) return undefined;
          holding = false;
          read.resolve();
          await answered.promise;

          return undefined;
        });

        const services = Layer.mergeAll(sandbox.layer, github.layer, IMAGE, DEPLOYED);

        const builder = yield* driveBuildOpened(
          workspaceId,
          MEMORY_PROVIDER,
          DRIVE_BASE_MISSING.WAIT,
        ).pipe(Effect.provide(services));

        assert.ok(builder !== null && !("waitingForBase" in builder));

        holding = true;

        const starting = yield* Effect.forkChild(
          driveRoundStarted(builder, 1, []).pipe(Effect.provide(services)),
        );

        yield* Effect.promise(() => read.promise);
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        answered.resolve();
        assert.ok((yield* Fiber.join(starting)) !== null);

        const kept = sandbox.state.sandboxes.get(builder.name)?.expiresAt ?? 0;
        assert.ok(kept > (yield* Clock.currentTimeMillis));
      }),
  );

  it.effect(
    "a drive whose copies are a day old opens again to refresh them, though it misses none",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { services } = copyingSandbox(installation, [
          printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nlanded\n`], "done"),
        ]);

        const builder = yield* driveBuildOpened(
          workspaceId,
          MEMORY_PROVIDER,
          DRIVE_BASE_MISSING.WAIT,
        ).pipe(Effect.provide(services));

        assert.ok(builder !== null && !("waitingForBase" in builder));
        const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
        assert.ok(round !== null);
        const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder,
          landed: polled.landed,
        }).pipe(Effect.provide(services));

        yield* TestClock.adjust(Duration.hours(1));
        assert.equal(
          yield* driveBuildOpened(workspaceId, MEMORY_PROVIDER, DRIVE_BASE_MISSING.WAIT).pipe(
            Effect.provide(services),
          ),
          null,
        );

        yield* TestClock.adjust(Duration.hours(20));

        const refresher = yield* driveBuildOpened(
          workspaceId,
          MEMORY_PROVIDER,
          DRIVE_BASE_MISSING.WAIT,
        ).pipe(Effect.provide(services));

        assert.ok(refresher !== null && !("waitingForBase" in refresher));
        const refresh = yield* driveRoundStarted(refresher, 1, []).pipe(Effect.provide(services));
        assert.deepEqual(refresh?.copies.map((copy) => copy.folder).sort(), [MONOLITH, RELAY]);
      }),
  );

  it.effect(
    "a copy that neither lands a repository nor grows on disk ends its round, failing what it had not copied",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { services } = copyingSandbox(installation, [
          printed(["copying-kib 40"], ""),
          printed([`${RELAY}\nlanded\n`, "copying-kib 40"], ""),
          printed([`${RELAY}\nlanded\n`, "copying-kib 40"], ""),
        ]);

        const builder = yield* builderOpened(workspaceId, services);
        const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
        assert.ok(round !== null);

        yield* TestClock.adjust(Duration.minutes(14));
        const grown = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
        yield* TestClock.adjust(Duration.minutes(14));
        const landed = yield* driveRoundPolled(builder, grown).pipe(Effect.provide(services));
        yield* TestClock.adjust(Duration.minutes(15));
        const stalled = yield* driveRoundPolled(builder, landed).pipe(Effect.provide(services));

        assert.deepEqual([grown.done, landed.done, stalled.done], [false, false, true]);
        assert.deepEqual(stalled.landed, [RELAY]);
        assert.deepEqual(yield* workspaceDriveFailures(workspaceId, PRODUCTION_HOME, EPOCH), [
          {
            repository: MONOLITH,
            failure: "the copy stopped making progress before it copied the repository",
          },
        ]);
      }),
  );

  it.effect("a builder that stopped mid-round ends the build and blames no repository", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);
      const { sandbox, services } = copyingSandbox(installation, []);

      const builder = yield* builderOpened(workspaceId, services);
      const round = yield* driveRoundStarted(builder, 1, []).pipe(Effect.provide(services));
      assert.ok(round !== null);
      Option.getOrThrow(Option.fromNullishOr(sandbox.state.sandboxes.get(builder.name))).status =
        "stopped";

      const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

      assert.deepEqual([polled.done, polled.builderGone], [true, true]);
      assert.deepEqual(yield* workspaceDriveFailures(workspaceId, PRODUCTION_HOME, EPOCH), []);
    }),
  );

  it.effect.each([
    {
      name: "reads it as gone",
      hooks: (closing: () => boolean): MemorySandboxHooks => ({ unseen: () => closing() }),
    },
    {
      name: "cannot read it",
      hooks: (closing: () => boolean): MemorySandboxHooks => ({
        refuse: (call) =>
          closing() && call === MEMORY_CALL.GET
            ? { status: 503, message: "the provider is unavailable" }
            : undefined,
      }),
    },
  ])(
    "a builder still standing when its build closes is deleted, though its provider $name",
    (row) =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);
        const closing = { now: false };
        const sandbox = memorySandbox(row.hooks(() => closing.now));

        const services = Layer.mergeAll(
          sandbox.layer,
          githubReaching([installation]).layer,
          IMAGE,
          DEPLOYED,
        );

        const builder = yield* builderOpened(workspaceId, services);
        closing.now = true;

        yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, { builder, landed: [] }).pipe(
          Effect.provide(services),
        );

        assert.equal(sandbox.state.sandboxes.has(builder.name), false);
      }),
  );

  it.effect(
    "a build whose builder cannot be read as it closes with repositories landed fails, keeping the builder to seal on its retry",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);
        const closing = { now: false };

        const sandbox = memorySandbox({
          refuse: (call) =>
            closing.now && call === MEMORY_CALL.GET
              ? { status: 503, message: "the provider is unavailable" }
              : undefined,
        });

        const services = Layer.mergeAll(
          sandbox.layer,
          githubReaching([installation]).layer,
          IMAGE,
          DEPLOYED,
        );

        const builder = yield* builderOpened(workspaceId, services);
        closing.now = true;

        const closed = yield* driveBuildClosed(workspaceId, MEMORY_PROVIDER, {
          builder,
          landed: [RELAY],
        }).pipe(Effect.provide(services), Effect.exit);

        assert.deepEqual(
          Option.map(Exit.findErrorOption(closed), (failure) => failure._tag),
          Option.some("SandboxUnavailable"),
        );
        assert.equal(sandbox.state.sandboxes.has(builder.name), true);
        assert.ok(Option.isNone(yield* workspaceSeedOf(workspaceId, PRODUCTION_HOME)));
      }),
  );

  it.effect(
    "waits while the provider's base snapshot builds, and fails once told not to wait",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);
        const sandbox = memorySandbox();

        const services = Layer.mergeAll(
          sandbox.layer,
          githubReaching([installation]).layer,
          Layer.succeed(AgentImage, {
            ...fixtureAgentImage(),
            base: () => Effect.fail(new ImageNotReady({})),
            fromBase: () => () => Effect.fail(new ImageNotReady({})),
          }),
        );

        const waiting = yield* driveBuildOpened(
          workspaceId,
          MEMORY_PROVIDER,
          DRIVE_BASE_MISSING.WAIT,
        ).pipe(Effect.provide(services));

        assert.deepEqual(waiting, { waitingForBase: true });
        assert.equal(sandbox.state.sandboxes.size, 0);

        const failed = yield* Effect.flip(
          driveBuildOpened(workspaceId, MEMORY_PROVIDER, DRIVE_BASE_MISSING.FAIL).pipe(
            Effect.provide(services),
          ),
        );

        assert.equal(failed._tag, "ImageNotReady");
      }),
  );

  it.effect("a build gives way to a turn queued in its workspace, never to another's", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);
      const member = yield* openGithubUser();
      const { sandbox, services } = copyingSandbox(installation, []);

      yield* turnQueued(member, yield* openWorkspace(member), LIVE_PICKUP);
      yield* builderOpened(workspaceId, services);
      yield* turnQueued(member, workspaceId, LIVE_PICKUP);

      const opened = yield* driveBuildOpened(
        workspaceId,
        MEMORY_PROVIDER,
        DRIVE_BASE_MISSING.WAIT,
      ).pipe(Effect.provide(services));

      assert.equal(opened, null);
      assert.equal(sandbox.state.made.length, 1);
    }),
  );

  it.effect.each([
    {
      name: "a device agent's turn",
      machine: AGENT_MACHINE.DEVICE,
      pickupLeftMs: LIVE_PICKUP.pickupLeftMs,
    },
    { name: "a turn whose pickup lapsed", machine: AGENT_MACHINE.VERCEL, pickupLeftMs: -1 },
  ])("a build opens beside $name queued in its workspace", (row) =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);
      const member = yield* openGithubUser();
      const { sandbox, services } = copyingSandbox(installation, []);

      yield* turnQueued(member, workspaceId, row);
      yield* builderOpened(workspaceId, services);

      assert.equal(sandbox.state.made.length, 1);
    }),
  );

  it.effect("a build the plan limit refuses its builder is skipped with a warning", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);
      const logged: { readonly level: string; readonly words: string }[] = [];

      const logger = Logger.layer([
        Logger.make((options) => {
          logged.push({
            level: options.logLevel,
            words: [options.message].flat().map(String).join(" "),
          });
        }),
      ]);

      const services = Layer.mergeAll(
        memorySandbox({ machines: 0 }).layer,
        githubReaching([installation]).layer,
        IMAGE,
        logger,
      );

      const opened = yield* driveBuildOpened(
        workspaceId,
        MEMORY_PROVIDER,
        DRIVE_BASE_MISSING.WAIT,
      ).pipe(Effect.provide(services));

      assert.equal(opened, null);
      assert.ok(
        logged.some(
          (each) =>
            each.level === "Warn" &&
            each.words.startsWith("seed build skipped: the provider's plan limit"),
        ),
      );
    }),
  );
});

function brokenReports() {
  const reported: unknown[] = [];

  const recorder = ErrorReporter.make(({ cause }) => {
    const defect = Cause.squash(cause);

    reported.push(
      Predicate.isTagged(defect, "WorkspaceDriveBroken") &&
        Predicate.hasProperty(defect, "broken") &&
        Predicate.hasProperty(defect, "detail")
        ? { broken: defect.broken, detail: defect.detail }
        : defect,
    );
  });

  return { reported, recorder };
}

it.effect(
  "a drive step that fails on every attempt reports the build broken once, on its last",
  () =>
    Effect.gen(function* () {
      const { reported, recorder } = brokenReports();
      const failing = Effect.fail(new SandboxUnavailable({ detail: "sandbox_stopped" }));

      const exits = yield* Effect.forEach([1, 2, 3, 4], (attempt) =>
        Effect.exit(
          driveStepTried("workspace-1", { attempt, maxAttempts: 4 }, failing).pipe(
            Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
          ),
        ),
      );

      assert.deepEqual(
        exits.map((exit) => Exit.isFailure(exit)),
        [true, true, true, true],
      );
      assert.deepEqual(reported, [{ broken: "fill_failed", detail: "SandboxUnavailable" }]);
    }),
);

it.effect.each([
  {
    said: "the provider refuses for good",
    failure: new SandboxCredentialRefused({ detail: "token expired" }),
  },
  {
    said: "a sandbox call says is never worth taking again",
    failure: new SandboxUnavailable({ retryable: false, detail: "not this deployment's sandbox" }),
  },
])("a drive step $said reports the build broken on its first attempt", ({ failure }) =>
  Effect.gen(function* () {
    const { reported, recorder } = brokenReports();

    yield* Effect.exit(
      driveStepTried("workspace-1", { attempt: 1, maxAttempts: 4 }, Effect.fail(failure)).pipe(
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
      ),
    );

    assert.deepEqual(reported, [{ broken: "fill_failed", detail: failure._tag }]);
  }),
);
