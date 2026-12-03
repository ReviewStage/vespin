/**
 * workspace-drive-build.test.ts -- a drive build's steps: a round copies what the drive misses, each outcome recorded as a poll reads it, a builder that stopped fails what it had not copied, and the builder closed leaves the drive.
 *
 * The sandboxes are the in-memory ones, a round's copy answered by a script
 * of its outcomes; GitHub is a script reaching the workspace's repositories;
 * the store is PGlite. Synthetic accounts and repository names throughout.
 */

import assert from "node:assert/strict";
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
import {
  driveBuildClosed,
  driveBuildOpened,
  driveRoundPolled,
  driveRoundStarted,
} from "./workspace-drive-build.js";

const EPOCH = new Date(0);

/** One installation for each test's workspace, since one installation connects to one workspace and the suite's tests share a database. */
const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 2 }, (_, index) => ({
  id: 9_100 + index,
  login: "Acme",
  accountId: 91_000 + index,
  repositories: [
    { owner: "Acme", name: "Relay" },
    { owner: "Acme", name: "Monolith" },
  ],
}));

let installationsConnected = 0;

const IMAGE = Layer.succeed(AgentImage, {
  reference: Effect.succeed("agent-image:fixture"),
  runner: Effect.succeed([]),
});

/** A workspace connected to the next installation, its owner the first. */
const openConnectedWorkspace = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const workspaceId = yield* openWorkspace(owner);
  const installation = INSTALLATIONS[installationsConnected++];
  assert.ok(installation);
  yield* connectWorkspaceGitHub(workspaceId, installation);

  return workspaceId;
});

/** In-memory sandboxes whose copy prints the outcomes `printed` answers at each read of its progress. */
function copyingSandbox(printed: () => string) {
  return memorySandbox({
    run: (command) =>
      command.ask.args[2] === "progress"
        ? { exitCode: 0, stdout: printed(), stderr: "" }
        : undefined,
  });
}

it.layer(getTestDB())("a workspace drive's build", (it) => {
  it.effect(
    "a round copies each repository the drive misses, records each outcome a poll reads, landed or failed with git's words, and the closed builder leaves the drive",
    () =>
      Effect.gen(function* () {
        const workspaceId = yield* openConnectedWorkspace;
        const reads = ["0\tlanded\n\0", "0\tlanded\n\x001\tfailed\nfatal: early EOF\n\0done"];
        const sandbox = copyingSandbox(() => reads.shift() ?? "");
        const services = Layer.mergeAll(sandbox.layer, githubReaching(INSTALLATIONS).layer, IMAGE);

        const builder = yield* driveBuildOpened(workspaceId).pipe(Effect.provide(services));
        assert.ok(builder !== null);
        const round = yield* driveRoundStarted(builder, 1).pipe(Effect.provide(services));
        assert.ok(round !== null);
        assert.deepEqual(round.copies.map((copy) => copy.folder).sort(), [
          "acme/monolith",
          "acme/relay",
        ]);

        const first = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));
        const second = yield* driveRoundPolled(builder, first).pipe(Effect.provide(services));

        assert.deepEqual([first.done, second.done], [false, true]);
        assert.deepEqual(yield* workspaceDriveRepositories(workspaceId), [round.copies[0]?.folder]);
        assert.deepEqual(yield* workspaceDriveFailures(workspaceId, EPOCH), [
          { repository: round.copies[1]?.folder, failure: "fatal: early EOF" },
        ]);

        yield* driveBuildClosed(builder).pipe(Effect.provide(services));
        assert.ok(sandbox.state.deleted.includes(builder.name));
        assert.deepEqual(sandbox.state.deletedDrives, []);
      }),
  );

  it.effect(
    "a builder that stopped mid-round fails every repository it had not copied, saying so",
    () =>
      Effect.gen(function* () {
        const workspaceId = yield* openConnectedWorkspace;
        const sandbox = copyingSandbox(() => "");
        const services = Layer.mergeAll(sandbox.layer, githubReaching(INSTALLATIONS).layer, IMAGE);

        const builder = yield* driveBuildOpened(workspaceId).pipe(Effect.provide(services));
        assert.ok(builder !== null);
        const round = yield* driveRoundStarted(builder, 1).pipe(Effect.provide(services));
        assert.ok(round !== null);
        Option.getOrThrow(Option.fromNullishOr(sandbox.state.sandboxes.get(builder.name))).status =
          "stopped";

        const polled = yield* driveRoundPolled(builder, round).pipe(Effect.provide(services));

        assert.equal(polled.done, true);
        assert.deepEqual(yield* workspaceDriveRepositories(workspaceId), []);
        assert.deepEqual(
          (yield* workspaceDriveFailures(workspaceId, EPOCH)).map((each) => each.failure),
          [
            "the build's sandbox stopped before it was copied",
            "the build's sandbox stopped before it was copied",
          ],
        );
      }),
  );
});
