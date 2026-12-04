import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import {
  workspaceDriveFailures,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { ImageNotReady } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Layer, Option } from "effect";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { workspaceDriveName } from "./workspace-drive.js";
import {
  driveBuildClosed,
  driveBuildOpened,
  driveRoundPolled,
  driveRoundStarted,
} from "./workspace-drive-build.js";
import { DRIVE_BASE_MISSING } from "./workspace-drive-build-vocabulary.js";

const EPOCH = new Date(0);

const RELAY = "acme/relay";

const MONOLITH = "acme/monolith";

const IMAGE = Layer.succeed(AgentImage, fixtureAgentImage());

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

const openConnectedWorkspace = (installation: InstallationFixture) =>
  Effect.gen(function* () {
    const workspaceId = yield* openWorkspace(yield* openGithubUser());
    yield* connectWorkspaceGitHub(workspaceId, installation);

    return workspaceId;
  });

function printed(outcomes: readonly string[], state: string): string {
  return `${outcomes.map((outcome) => `${outcome}\0`).join("")}${state}`;
}

function copyingSandbox(installation: InstallationFixture, reads: string[]) {
  const sandbox = memorySandbox({
    run: (command) =>
      command.ask.args[2] === "progress"
        ? { exitCode: 0, stdout: reads.shift() ?? "", stderr: "" }
        : undefined,
  });

  return {
    sandbox,
    services: Layer.mergeAll(sandbox.layer, githubReaching([installation]).layer, IMAGE),
  };
}

const builderOpened = (
  workspaceId: string,
  services: ReturnType<typeof copyingSandbox>["services"],
) =>
  Effect.gen(function* () {
    const opened = yield* driveBuildOpened(workspaceId, DRIVE_BASE_MISSING.WAIT).pipe(
      Effect.provide(services),
    );

    assert.ok(opened !== null && !("waitingForBase" in opened));

    return opened;
  });

it.layer(getTestDB())("a workspace drive's build", (it) => {
  it.effect(
    "a round copies each repository the drive misses, records each outcome a poll reads, landed or failed with git's words, and closing leaves the drive",
    () =>
      Effect.gen(function* () {
        const installation = ownInstallation();
        const workspaceId = yield* openConnectedWorkspace(installation);

        const { sandbox, services } = copyingSandbox(installation, [
          printed([`${RELAY}\nlanded\n`], ""),
          printed([`${RELAY}\nlanded\n`, `${MONOLITH}\nfailed\nfatal: early EOF\n`], "done"),
        ]);

        const builder = yield* builderOpened(workspaceId, services);
        const round = yield* driveRoundStarted(builder, 1).pipe(Effect.provide(services));
        assert.ok(round !== null);
        assert.deepEqual(round.copies.map((copy) => copy.folder).sort(), [MONOLITH, RELAY]);

        const first = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
        const second = yield* driveRoundPolled(builder, first).pipe(Effect.provide(services));

        assert.deepEqual([first.done, second.done], [false, true]);
        assert.deepEqual(yield* workspaceDriveRepositories(workspaceId), [RELAY]);
        assert.deepEqual(yield* workspaceDriveFailures(workspaceId, EPOCH), [
          { repository: MONOLITH, failure: "fatal: early EOF" },
        ]);

        yield* driveBuildClosed(workspaceId).pipe(Effect.provide(services));
        assert.ok(sandbox.state.deleted.includes(workspaceDriveName(workspaceId)));
        assert.deepEqual(sandbox.state.deletedDrives, []);
      }),
  );

  it.effect("a copy whose process died fails each repository it had not copied, saying so", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);

      const { services } = copyingSandbox(installation, [printed([`${RELAY}\nlanded\n`], "dead")]);

      const builder = yield* builderOpened(workspaceId, services);
      const round = yield* driveRoundStarted(builder, 1).pipe(Effect.provide(services));
      assert.ok(round !== null);

      const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

      assert.deepEqual([polled.done, polled.builderGone], [true, false]);
      assert.deepEqual(yield* workspaceDriveRepositories(workspaceId), [RELAY]);
      assert.deepEqual(yield* workspaceDriveFailures(workspaceId, EPOCH), [
        { repository: MONOLITH, failure: "the copy stopped before it copied the repository" },
      ]);
    }),
  );

  it.effect("a builder that stopped mid-round ends the build and blames no repository", () =>
    Effect.gen(function* () {
      const installation = ownInstallation();
      const workspaceId = yield* openConnectedWorkspace(installation);
      const { sandbox, services } = copyingSandbox(installation, []);

      const builder = yield* builderOpened(workspaceId, services);
      const round = yield* driveRoundStarted(builder, 1).pipe(Effect.provide(services));
      assert.ok(round !== null);
      Option.getOrThrow(Option.fromNullishOr(sandbox.state.sandboxes.get(builder.name))).status =
        "stopped";

      const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

      assert.deepEqual([polled.done, polled.builderGone], [true, true]);
      assert.deepEqual(yield* workspaceDriveFailures(workspaceId, EPOCH), []);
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

        const waiting = yield* driveBuildOpened(workspaceId, DRIVE_BASE_MISSING.WAIT).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(waiting, { waitingForBase: true });
        assert.equal(sandbox.state.sandboxes.size, 0);

        const failed = yield* Effect.flip(
          driveBuildOpened(workspaceId, DRIVE_BASE_MISSING.FAIL).pipe(Effect.provide(services)),
        );

        assert.equal(failed._tag, "ImageNotReady");
      }),
  );
});
