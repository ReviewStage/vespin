import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  hostWorkspaceSeed,
  hostWorkspaceSeedFailures,
  recordHostWorkspaceSeedImage,
  recordHostWorkspaceSeedPublished,
} from "@repo/database/models/host-workspace-seeds";
import { device } from "@repo/database/schemas/device";
import { getTestDB, openHost } from "@repo/database/testing";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { SandboxUnavailable } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { keptAfterResponse } from "../http/after-response.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  type InstallationFixture,
  memberRepositoryJson,
  openTokenMember,
} from "../testing/github-app-fake.js";
import { hostSandboxOver } from "../testing/host-sandbox-fake.js";
import {
  HostSeedBuilds,
  type SeedRound,
  seedBuildClosed,
  seedBuildOpened,
  seedRoundPolled,
  seedRoundStarted,
  workspaceSeedBuildsStarted,
} from "./host-workspace-seed.js";
import { HostSandbox } from "./machine/host-sandbox.js";

const EPOCH = new Date(0);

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

const openSeedingMac = (
  reads: string[],
  memberReads: ReadonlySet<string>,
  installation: InstallationFixture,
) =>
  Effect.gen(function* () {
    const userId = yield* openTokenMember();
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

    const github = githubReaching([installation], GITHUB_APP_WITH_TOKENS, undefined, (sent) => {
      if (sent.headers.get("authorization")?.includes(GITHUB_FIXTURE_MEMBER.TOKEN) !== true) {
        return undefined;
      }

      const read = installation.repositories.find(
        (each) => memberReads.has(each.name) && sent.url.endsWith(`/repos/Acme/${each.name}`),
      );

      return read === undefined
        ? Response.json({ message: "Not Found" }, { status: 404 })
        : Response.json(memberRepositoryJson(read, false));
    });

    const opened: string[] = [];
    const published: string[] = [];

    const mac = Layer.succeed(HostSandbox, {
      ...sandbox.service,
      pinnedImage: Effect.succeedSome(PINNED),
      ownDriveStands: () => Effect.succeed(false),
      deleteDrive: () => Effect.void,
      updateNetworkPolicy: () => Effect.void,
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
      seedDeleted: () => Effect.void,
    });

    const services = Layer.mergeAll(sandbox.layer, github.layer, mac);

    return { key, sandbox, services, opened, published };
  });

const macSeedBuilt = (reads: string[], memberReads: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const mac = yield* openSeedingMac(reads, memberReads, ownInstallation());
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
        const { userId, deviceId, organizationId } = yield* openHost(yield* openTokenMember());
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
          at: EPOCH,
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
      const { key, sandbox, services, builder, opened, published } = yield* macSeedBuilt(
        ["acme/relay\nlanded\n\0acme/monolith\nlanded\n\0done"],
        new Set(["Relay", "Monolith"]),
      );

      const built = yield* hostWorkspaceSeed(key);
      const base = published[0] ?? "";
      const copies = () => sandbox.state.commands.filter((command) => command.detached).length;
      const copied = copies();
      yield* recordHostWorkspaceSeedImage(key, base, OLDER);
      const mac = yield* Effect.provide(Effect.service(HostSandbox), services);

      const undeleted = yield* seedBuildOpened(key).pipe(
        Effect.provideService(HostSandbox, {
          ...mac,
          delete: (name) =>
            Effect.flatMap(mac.get(name), (standing) =>
              standing === undefined
                ? mac.delete(name)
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

  it.effect("publishes an empty seed once on a Mac whose workspace has no repositories", () =>
    Effect.gen(function* () {
      const { key, services, opened, published } = yield* openSeedingMac([], new Set(), {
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
    "copies only the repositories its member reads on GitHub and publishes them as the seed's next generation",
    () =>
      Effect.gen(function* () {
        const { key, sandbox, builder, round, opened, published } = yield* macSeedBuilt(
          ["acme/relay\nlanded\n\0done"],
          new Set(["Relay"]),
        );

        const seed = yield* hostWorkspaceSeed(key);

        assert.deepEqual(opened, ["vespin-seed-empty-v1.qcow2"]);
        assert.deepEqual(
          round.copies.map((copy) => copy.folder),
          ["acme/relay"],
        );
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
            repositories: ["acme/relay"],
            sizeBytes: SEED_BYTES,
          }),
        );
        assert.match(published[0] ?? "", /^ws-[0-9a-f]{32}-g1\.qcow2$/u);
        assert.deepEqual(
          (yield* hostWorkspaceSeedFailures(key, EPOCH)).map((each) => each.repository),
          ["acme/monolith"],
        );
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
        const { key, published } = yield* macSeedBuilt(
          ["acme/relay\nlanded\n\0done"],
          new Set(["Relay", "Monolith"]),
        );

        expect({
          repositories: Option.map(yield* hostWorkspaceSeed(key), (seed) => seed.repositories),
          published: published.length,
          failures: (yield* hostWorkspaceSeedFailures(key, EPOCH)).map(
            ({ repository, failure }) => ({ repository, failure }),
          ),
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
          new Set(["Relay", "Monolith"]),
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
        expect(
          sandbox.state.commands.filter((command) => command.ask.args.includes("cleared")).length,
        ).toBe(1);
        expect(
          (yield* hostWorkspaceSeedFailures(key, EPOCH)).find(
            (each) => each.repository === "acme/monolith",
          )?.failure,
        ).toBe("the copy stopped making progress before it copied the repository");

        yield* seedBuildClosed(builder, grown).pipe(Effect.provide(services));
        expect(grown.landed).toEqual(["acme/relay"]);
        expect(published).toEqual([]);
      }),
  );
});
