/**
 * workspace-drive-build.test.ts -- a drive build's steps: a round copies what the drive misses and records each outcome a poll reads, a copy whose process died fails what it had not copied, a builder that stopped ends the build blaming no repository, and closing leaves the drive.
 *
 * The sandboxes are the in-memory ones, a round's copy answered by a script
 * of what its progress prints; GitHub is a script reaching the workspace's
 * repositories; the store is PGlite. Synthetic accounts and repository names
 * throughout.
 */

import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import {
  workspaceDriveFailures,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Layer, Option } from "effect";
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

const EPOCH = new Date(0);

const RELAY = "acme/relay";

const MONOLITH = "acme/monolith";

const IMAGE = Layer.succeed(AgentImage, {
  reference: Effect.succeed("agent-image:fixture"),
  runner: Effect.succeed([]),
});

/** An installation of this test's own, reaching both repositories, since one installation connects to one workspace and the suite's tests share a database. */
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

/** A workspace connected to the installation given, its owner the first. */
const openConnectedWorkspace = (installation: InstallationFixture) =>
  Effect.gen(function* () {
    const workspaceId = yield* openWorkspace(yield* openGithubUser());
    yield* connectWorkspaceGitHub(workspaceId, installation);

    return workspaceId;
  });

/** What a copy's progress prints for its outcomes and how it stands, as `repository-copies.ts`'s progress script prints it. */
function printed(outcomes: readonly string[], state: string): string {
  return `${outcomes.map((outcome) => `${outcome}\0`).join("")}${state}`;
}

/** In-memory sandboxes whose copy prints what `reads` answers at each read of its progress, and the services a build runs on over them. */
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

        const builder = yield* driveBuildOpened(workspaceId).pipe(Effect.provide(services));
        assert.ok(builder !== null);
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

      const builder = yield* driveBuildOpened(workspaceId).pipe(Effect.provide(services));
      assert.ok(builder !== null);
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

      const builder = yield* driveBuildOpened(workspaceId).pipe(Effect.provide(services));
      assert.ok(builder !== null);
      const round = yield* driveRoundStarted(builder, 1).pipe(Effect.provide(services));
      assert.ok(round !== null);
      Option.getOrThrow(Option.fromNullishOr(sandbox.state.sandboxes.get(builder.name))).status =
        "stopped";

      const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

      assert.deepEqual([polled.done, polled.builderGone], [true, true]);
      assert.deepEqual(yield* workspaceDriveFailures(workspaceId, EPOCH), []);
    }),
  );
});
