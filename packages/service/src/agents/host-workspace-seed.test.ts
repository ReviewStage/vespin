import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { hostSandboxNamed, recordHostSandbox } from "@repo/database/models/host-sandboxes";
import {
  hostWorkspaceSeed,
  hostWorkspaceSeedFailures,
  recordHostWorkspaceSeedFailures,
  recordHostWorkspaceSeedImage,
  recordHostWorkspaceSeedPublished,
} from "@repo/database/models/host-workspace-seeds";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { device } from "@repo/database/schemas/device";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { getTestDB, hostSandboxOn, openHost } from "@repo/database/testing";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { SANDBOX_REQUEST_KIND } from "@repo/features/sandbox-request-wire";
import { SandboxUnavailable } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { keptAfterResponse } from "../http/after-response.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { answeredUntilDone, fakeMac, macAnswered, macSeenNow } from "../testing/host-mac-fake.js";
import { hostSandboxOver } from "../testing/host-sandbox-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import {
  HostSeedBuilds,
  type SeedRound,
  seedBuildClosed,
  seedBuilderName,
  seedBuildOpened,
  seedRoundPolled,
  seedRoundStarted,
  workspaceSeedBuildsStarted,
} from "./host-workspace-seed.js";
import { HostSandbox, hostSandboxOf } from "./machine/host-sandbox.js";

const PINNED = `sha256:${"ab".repeat(32)}`;

const OLDER = `sha256:${"cd".repeat(32)}`;

const SEED_BYTES = 734_003_200;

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

const openSeedingMac = (reads: string[], installation: InstallationFixture) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();
    const host = yield* openHost(userId);
    const key = { userId, deviceId: host.deviceId, organizationId: host.organizationId };
    yield* connectWorkspaceGitHub(host.organizationId, installation);
    yield* Database.use((db) =>
      db
        .update(device)
        .set({ capabilities: [DEVICE_CAPABILITY.RUNS_VMS, DEVICE_CAPABILITY.VM_SEEDS] })
        .where(eq(device.id, host.deviceId)),
    );

    const sandbox = memorySandbox({
      run: (command) =>
        command.ask.args[2] === "progress"
          ? { exitCode: 0, stdout: reads.shift() ?? "", stderr: "" }
          : undefined,
    });

    const github = githubReaching([installation], GITHUB_APP_WITH_TOKENS);
    const opened: string[] = [];
    const published: string[] = [];

    const mac = Layer.succeed(HostSandbox, {
      ...sandbox.service,
      pinnedImage: Effect.succeedSome(PINNED),
      seedBuilderOpened: (ask) =>
        Effect.andThen(
          Effect.sync(() => opened.push(ask.base)),
          sandbox.service.create({
            label: ask.name,
            from: { blank: true },
            tags: {},
            env: {},
          }),
        ),
      seedPublished: (_name, base) =>
        Effect.as(
          Effect.sync(() => published.push(base)),
          SEED_BYTES,
        ),
      seedBuilderDeleted: ({ name }) => Effect.orDie(sandbox.service.delete(name)),
      seedDeleted: () => Effect.void,
    });

    const services = Layer.mergeAll(sandbox.layer, github.layer, mac, LOCAL_AGENT_ENVIRONMENT);

    return { key, sandbox, services, opened, published };
  });

const KEYS = Redacted.make(`1:${randomBytes(32).toString("base64")}`);

const RING = Result.getOrThrow(parseKeyRing(KEYS));

const openRequestedMac = Effect.gen(function* () {
  const { key, services } = yield* openSeedingMac([], ownInstallation());
  const context = yield* Effect.context<DatabaseServices>();
  const mac = fakeMac();
  const image = Effect.succeed(`ghcr.io/stageinc/agent-image@${PINNED}`);
  const name = seedBuilderName(key);

  const builderWanted = Effect.map(
    hostSandboxNamed(name),
    Option.map((row) => row.desiredState),
  );

  return {
    key,
    mac,
    name,
    builderWanted,
    answering: Effect.andThen(
      macSeenNow(key.deviceId),
      macAnswered(RING, key.userId, key.deviceId, mac),
    ),
    services: Layer.merge(
      services,
      Layer.succeed(HostSandbox, hostSandboxOf({ context, keys: KEYS, image })),
    ),
  };
});

const MAC_SLEEP = Duration.minutes(2);

const macSeedBuilt = (reads: string[]) =>
  Effect.gen(function* () {
    const mac = yield* openSeedingMac(reads, ownInstallation());
    const { key, services } = mac;
    const builder = yield* seedBuildOpened(key).pipe(Effect.provide(services));
    assert.ok(builder !== null);
    const round = yield* seedRoundStarted(builder).pipe(Effect.provide(services));
    assert.ok(round !== null);
    const polled = yield* seedRoundPolled(builder, round).pipe(Effect.provide(services));
    yield* seedBuildClosed(builder, polled).pipe(Effect.provide(services));

    return { ...mac, builder, round };
  });

it.layer(getTestDB())("a Mac's workspace seed build", (it) => {
  it.effect(
    "starts after the answer to a repository change, unless the seed is whole and on the pinned image",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const { userId, deviceId, organizationId } = yield* openHost(yield* openGithubUser());
        const key = { userId, deviceId, organizationId };
        yield* connectWorkspaceGitHub(organizationId, installation);
        yield* Database.use((db) =>
          db
            .update(device)
            .set({ capabilities: [DEVICE_CAPABILITY.VM_SEEDS] })
            .where(eq(device.id, deviceId)),
        );

        const sandbox = memorySandbox();
        const asked: unknown[] = [];
        const after = keptAfterResponse();

        const services = Layer.mergeAll(
          sandbox.layer,
          Layer.succeed(HostSandbox, {
            ...hostSandboxOver(sandbox.service),
            pinnedImage: Effect.succeedSome(PINNED),
          }),
          githubReaching([installation], GITHUB_APP_WITH_TOKENS).layer,
          after.layer,
          Layer.succeed(HostSeedBuilds, {
            started: (each) => Effect.sync(() => void asked.push(each)),
          }),
        );

        const changed = workspaceSeedBuildsStarted(organizationId).pipe(Effect.provide(services));

        yield* changed;
        expect(asked).toEqual([]);
        yield* after.run;
        expect(asked).toEqual([key]);

        yield* recordHostWorkspaceSeedPublished({
          ...key,
          generation: 1,
          base: "seed-1.raw",
          repositories: ["acme/relay", "acme/monolith"],
          sizeBytes: SEED_BYTES,
          imageDigest: PINNED,
          at: new Date(0),
        });
        yield* changed;
        yield* after.run;
        expect(asked).toEqual([key]);

        yield* recordHostWorkspaceSeedImage(key, "seed-1.raw", OLDER);
        yield* changed;
        yield* after.run;
        expect(asked).toEqual([key, key]);
      }),
  );

  it.effect("takes a new image in place, copying and publishing nothing again", () =>
    Effect.gen(function* () {
      const { key, sandbox, services, builder, opened, published } = yield* macSeedBuilt([
        "acme/relay\nlanded\n\0acme/monolith\nlanded\n\0done",
      ]);

      const built = yield* hostWorkspaceSeed(key);
      const base = published[0] ?? "";
      const copies = () => sandbox.state.commands.filter((command) => command.detached).length;
      const copied = copies();
      yield* recordHostWorkspaceSeedImage(key, base, OLDER);
      const mac = yield* Effect.provide(Effect.service(HostSandbox), services);

      const undeleted = yield* seedBuildOpened(key).pipe(
        Effect.provideService(HostSandbox, {
          ...mac,
          seedBuilderDeleted: (row) =>
            Effect.flatMap(mac.get(row.name), (standing) =>
              standing === undefined
                ? mac.seedBuilderDeleted(row)
                : Effect.fail(new SandboxUnavailable({ detail: "the Mac went to sleep" })),
            ),
        }),
        Effect.provide(services),
        Effect.flip,
      );

      expect(undeleted._tag).toBe("SandboxUnavailable");
      expect(Option.map(yield* hostWorkspaceSeed(key), (seed) => seed.imageDigest)).toEqual(
        Option.some(OLDER),
      );

      expect(yield* seedBuildOpened(key).pipe(Effect.provide(services))).toBeNull();

      expect(yield* hostWorkspaceSeed(key)).toEqual(built);
      expect(Option.map(built, (seed) => seed.imageDigest)).toEqual(Option.some(PINNED));
      expect(opened).toEqual(["vespin-seed-empty-v1.qcow2", base, base]);
      expect(published).toEqual([base]);
      expect(copies()).toBe(copied);
      expect(yield* sandbox.service.get(builder.name)).toBeUndefined();
    }),
  );

  it.effect("waits out a repository's failed copy before it starts again", () =>
    Effect.gen(function* () {
      const { key, services } = yield* openSeedingMac([], ownInstallation());
      const asked: unknown[] = [];

      const warmed = workspaceSeedBuildsStarted(key.organizationId).pipe(
        Effect.provide(services),
        Effect.provideService(HostSeedBuilds, {
          started: (each) => Effect.sync(() => void asked.push(each)),
        }),
      );

      yield* recordHostWorkspaceSeedPublished({
        ...key,
        generation: 1,
        base: "seed-1.raw",
        repositories: ["acme/relay"],
        sizeBytes: SEED_BYTES,
        imageDigest: PINNED,
        at: new Date(0),
      });

      const failure = [{ repository: "Acme/Monolith", failure: "fatal: early EOF" }];
      yield* recordHostWorkspaceSeedFailures(key, failure, Duration.hours(1));
      yield* warmed;
      expect(asked).toEqual([]);

      yield* recordHostWorkspaceSeedFailures(key, failure, Duration.millis(1));
      yield* Effect.promise(() => delay(20));
      yield* warmed;
      expect(asked).toEqual([key]);
    }),
  );

  it.effect("publishes an empty seed once on a Mac whose workspace has no repositories", () =>
    Effect.gen(function* () {
      const { key, services, opened, published } = yield* openSeedingMac([], {
        ...ownInstallation(),
        repositories: [],
      });

      const asked: unknown[] = [];

      const warmed = workspaceSeedBuildsStarted(key.organizationId).pipe(
        Effect.provide(services),
        Effect.provideService(HostSeedBuilds, {
          started: (each) => Effect.sync(() => void asked.push(each)),
        }),
      );

      yield* warmed;
      expect(asked).toEqual([key]);

      const builder = yield* seedBuildOpened(key).pipe(Effect.provide(services));

      if (builder === null) return yield* Effect.die("the empty seed's build did not open");
      expect(yield* seedRoundStarted(builder).pipe(Effect.provide(services))).toBeNull();
      yield* seedBuildClosed(builder, null).pipe(Effect.provide(services));

      expect(
        Option.map(yield* hostWorkspaceSeed(key), ({ generation, repositories, imageDigest }) => ({
          generation,
          repositories,
          imageDigest,
        })),
      ).toEqual(Option.some({ generation: 1, repositories: [], imageDigest: PINNED }));

      yield* warmed;
      expect(asked).toEqual([key]);
      expect(yield* seedBuildOpened(key).pipe(Effect.provide(services))).toBeNull();
      expect(opened).toEqual(["vespin-seed-empty-v1.qcow2"]);
      expect(published.length).toBe(1);
    }),
  );

  it.effect(
    "copies every repository its workspace connects for a member with no saved GitHub token, and publishes them as the seed's next generation",
    () =>
      Effect.gen(function* () {
        const { key, sandbox, builder, round, opened, published } = yield* macSeedBuilt([
          "acme/relay\nlanded\n\0acme/monolith\nlanded\n\0done",
        ]);

        const seed = yield* hostWorkspaceSeed(key);

        assert.deepEqual(opened, ["vespin-seed-empty-v1.qcow2"]);
        assert.deepEqual(round.copies.map((copy) => copy.folder).toSorted(), [
          "acme/monolith",
          "acme/relay",
        ]);
        assert.deepEqual(
          Option.map(seed, ({ generation, base, repositories, sizeBytes }) => ({
            generation,
            base,
            repositories,
            sizeBytes,
          })),
          Option.some({
            generation: 1,
            base: published[0],
            repositories: ["acme/monolith", "acme/relay"],
            sizeBytes: SEED_BYTES,
          }),
        );
        assert.match(published[0] ?? "", /^ws-[0-9a-f]{32}-g1\.qcow2$/u);
        assert.deepEqual(yield* hostWorkspaceSeedFailures(key), []);
        assert.deepEqual(
          sandbox.state.commands.flatMap((command) => (command.detached ? [command.ask.cwd] : [])),
          ["/seed"],
        );
        assert.ok(sandbox.state.deleted.includes(builder.name));
      }),
  );

  it.effect(
    "a copy that says it is done without saying how a repository went fails that repository and still publishes what landed",
    () =>
      Effect.gen(function* () {
        const { key, published } = yield* macSeedBuilt(["acme/relay\nlanded\n\0done"]);

        expect({
          repositories: Option.map(yield* hostWorkspaceSeed(key), (seed) => seed.repositories),
          published: published.length,
          failures: (yield* hostWorkspaceSeedFailures(key)).map(({ repository, failure }) => ({
            repository,
            failure,
          })),
        }).toEqual({
          repositories: Option.some(["acme/relay"]),
          published: 1,
          failures: [
            {
              repository: "acme/monolith",
              failure: "the copy finished without saying how the repository went",
            },
          ],
        });
      }),
  );

  it.effect(
    "ends and clears a copy that stops making progress, and publishes nothing from a round that never ended",
    () =>
      Effect.gen(function* () {
        const { key, sandbox, services, published } = yield* openSeedingMac(
          [
            "copying-kib 40\0",
            "copying-kib 40\0acme/relay\nlanded\n\0",
            "copying-kib 40\0acme/relay\nlanded\n\0",
          ],
          ownInstallation(),
        );

        const builder = yield* seedBuildOpened(key).pipe(Effect.provide(services));
        assert.ok(builder !== null);
        const round = yield* seedRoundStarted(builder).pipe(Effect.provide(services));
        assert.ok(round !== null);

        const polledAfter = (minutes: number, from: SeedRound) =>
          Effect.andThen(
            TestClock.adjust(Duration.minutes(minutes)),
            seedRoundPolled(builder, from).pipe(Effect.provide(services)),
          );

        const started = yield* polledAfter(14, round);
        const grown = yield* polledAfter(14, started);
        const stalled = yield* polledAfter(15, grown);

        expect([started.done, grown.done, stalled.done]).toEqual([false, false, true]);
        expect(sandbox.state.commands.some((command) => command.ask.args.includes("cleared"))).toBe(
          true,
        );
        expect(
          (yield* hostWorkspaceSeedFailures(key)).find(
            (each) => each.repository === "acme/monolith",
          )?.failure,
        ).toBe("the copy stopped making progress before it copied the repository");

        yield* seedBuildClosed(builder, grown).pipe(Effect.provide(services));
        expect(grown.landed).toEqual(["acme/relay"]);
        expect(published).toEqual([]);
      }),
  );

  it.effect(
    "ends inside its function's life with its builder wanted gone when the Mac goes silent as it makes it",
    () =>
      Effect.gen(function* () {
        const { key, mac, builderWanted, answering, services } = yield* openRequestedMac;
        mac.silentOn.add(SANDBOX_REQUEST_KIND.CREATE);
        const from = yield* Clock.currentTimeMillis;

        const opened = yield* answeredUntilDone(
          seedBuildOpened(key).pipe(Effect.provide(services)),
          answering,
          Duration.seconds(2),
        );

        const tookSeconds = ((yield* Clock.currentTimeMillis) - from) / 1000;

        expect(opened).toBeNull();
        expect(tookSeconds).toBeLessThan(FUNCTION_DURATION_LIMIT_SECONDS);
        expect(yield* builderWanted).toEqual(Option.some(HOST_SANDBOX_STATE.DELETED));
      }),
  );

  it.effect(
    "wants only its own builder gone from a sleeping Mac without failing, as it opens or closes",
    () =>
      Effect.gen(function* () {
        const { key, mac, name, builderWanted, answering, services } = yield* openRequestedMac;

        const { key: othersKey } = yield* openSeedingMac([], ownInstallation());
        const othersName = seedBuilderName({ ...othersKey, organizationId: key.organizationId });

        yield* Effect.forEach(
          [
            { ...hostSandboxOn(key, {}), name },
            {
              ...hostSandboxOn({ ...othersKey, organizationId: key.organizationId }, {}),
              name: othersName,
            },
          ],
          (row) =>
            recordHostSandbox({
              ...row,
              kind: HOST_SANDBOX_KIND.WORKSPACE_SOURCE,
              desiredState: HOST_SANDBOX_STATE.CREATING,
            }),
        );
        yield* TestClock.adjust(MAC_SLEEP);

        expect(yield* seedBuildOpened(key).pipe(Effect.provide(services))).toBeNull();
        expect(yield* builderWanted).toEqual(Option.some(HOST_SANDBOX_STATE.DELETED));
        expect(mac.seen).toEqual([]);

        yield* macSeenNow(key.deviceId);

        const builder = yield* answeredUntilDone(
          seedBuildOpened(key).pipe(Effect.provide(services)),
          answering,
        );

        assert.ok(builder !== null);
        expect(yield* builderWanted).toEqual(Option.some(HOST_SANDBOX_STATE.RUNNING));
        yield* TestClock.adjust(MAC_SLEEP);
        yield* seedBuildClosed(builder, null).pipe(Effect.provide(services));
        expect(yield* builderWanted).toEqual(Option.some(HOST_SANDBOX_STATE.DELETED));
        expect(
          Option.map(yield* hostSandboxNamed(othersName), ({ desiredState }) => desiredState),
        ).toEqual(Option.some(HOST_SANDBOX_STATE.CREATING));
      }),
  );
});
