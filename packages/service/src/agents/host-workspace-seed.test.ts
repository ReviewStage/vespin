import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  hostWorkspaceSeed,
  hostWorkspaceSeedFailures,
  recordHostWorkspaceSeedFailures,
} from "@repo/database/models/host-workspace-seeds";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { getTestDB, openAgentOnOwnTask, openHost } from "@repo/database/testing";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option } from "effect";
import { expect } from "vitest";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  type InstallationFixture,
  memberRepositoryJson,
  openTokenMember,
} from "../testing/github-app-fake.js";
import {
  HostSeedBuilds,
  launchSeedOf,
  seedBuildClosed,
  seedBuildOpened,
  seedRoundPolled,
  seedRoundStarted,
} from "./host-workspace-seed.js";
import { HostSandbox } from "./machine/host-sandbox.js";

const EPOCH = new Date(0);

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

const macSeedBuilt = (reads: string[], memberReads: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const installation = ownInstallation();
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
    const builder = yield* seedBuildOpened(key).pipe(Effect.provide(services));
    assert.ok(builder !== null);
    const round = yield* seedRoundStarted(builder).pipe(Effect.provide(services));
    assert.ok(round !== null);
    const polled = yield* seedRoundPolled(builder, round).pipe(Effect.provide(services));
    yield* seedBuildClosed(builder, polled).pipe(Effect.provide(services));

    return { key, sandbox, builder, round, opened, published };
  });

it.layer(getTestDB())("a Mac's workspace seed build", (it) => {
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
    "a launch asks for its Mac's seed build again though the last build failed to copy every repository",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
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
        const agentId = yield* openAgentOnOwnTask(userId, host.organizationId);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ sandboxProvider: SANDBOX_PROVIDER.HOST, deviceId: host.deviceId })
            .where(eq(agentTable.id, agentId)),
        );
        yield* recordHostWorkspaceSeedFailures(
          key,
          [
            { repository: "acme/relay", failure: "the clone timed out" },
            { repository: "acme/monolith", failure: "the clone timed out" },
          ],
          new Date(yield* Clock.currentTimeMillis),
        );

        const asked: string[] = [];

        const builds = Layer.succeed(HostSeedBuilds, {
          started: (started) => Effect.sync(() => void asked.push(started.deviceId)),
        });

        yield* launchSeedOf({ id: agentId, sandboxProvider: SANDBOX_PROVIDER.HOST }).pipe(
          Effect.provide(Layer.merge(githubReaching([installation]).layer, builds)),
        );

        expect(asked).toEqual([host.deviceId]);
      }),
  );
});
