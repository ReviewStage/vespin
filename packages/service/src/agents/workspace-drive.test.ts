import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { workspaceDriveRepositories } from "@repo/database/models/workspace-drive-repositories";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { Sandbox } from "@repo/sandbox";
import { type MemoryCommand, memorySandbox } from "@repo/sandbox/testing";
import { Deferred, Effect } from "effect";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
} from "../testing/github-app-fake.js";
import type { SandboxRunner } from "./machine/sandbox-checkout.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { fillWorkspaceDrive, pruneWorkspaceDrive } from "./workspace-drive.js";

const IMAGE = "agent-image:fixture";
const { VARIABLE } = REPOSITORY_SANDBOX_CONTRACT;

const run: SandboxRunner = (effect) => Effect.runPromise(effect);

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const installationOf = (id: number, names: readonly string[]): InstallationFixture => ({
  id,
  login: "acme",
  repositories: names.map((name) => ({ owner: "acme", name })),
});

const foldersOf = (command: MemoryCommand) =>
  (command.ask.env?.[VARIABLE.SYNC_LIST] ?? "").split("\n").map((line) => line.split(" ")[0]);

const isSync = (command: MemoryCommand) => Object.hasOwn(command.ask.env ?? {}, VARIABLE.SYNC_LIST);

const syncedOf = (commands: readonly MemoryCommand[]) => commands.filter(isSync).flatMap(foldersOf);

const isPrune = (command: MemoryCommand) => Object.hasOwn(command.ask.env ?? {}, VARIABLE.KEEP);

function fixture(failing?: string, stalled?: Deferred.Deferred<void>) {
  return memorySandbox({
    run: (command) => {
      if (stalled !== undefined && isSync(command)) {
        return Effect.andThen(Deferred.succeed(stalled, undefined), Effect.never);
      }

      return failing !== undefined && isSync(command) && foldersOf(command).includes(failing)
        ? { exitCode: 0, stdout: `failed ${failing}\n`, stderr: "" }
        : undefined;
    },
  });
}

type Workspace = { readonly workspaceId: string; readonly userId: string };

const filled = (
  memory: ReturnType<typeof memorySandbox>,
  installation: InstallationFixture,
  workspace: Workspace,
  repositories: readonly string[],
) =>
  fillWorkspaceDrive(run, IMAGE, workspace, repositories).pipe(
    Effect.provide(githubReaching([installation]).layer),
    Effect.provideService(Sandbox, memory.service),
  );

const pruned = (
  memory: ReturnType<typeof memorySandbox>,
  installation: InstallationFixture,
  workspace: Workspace,
) =>
  pruneWorkspaceDrive(run, IMAGE, workspace).pipe(
    Effect.provide(githubReaching([installation]).layer),
    Effect.provideService(Sandbox, memory.service),
  );

const connected = (installation: InstallationFixture) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const workspaceId = yield* openWorkspace(userId);
    yield* connectWorkspaceGitHub(workspaceId, installation);

    return { workspaceId, userId };
  });

it.layer(getTestDB())("a workspace's drive", (it) => {
  it.effect(
    "a disconnect prunes the folder and the row of the repository lost, and syncs nothing",
    () =>
      Effect.gen(function* () {
        const both = installationOf(7204, ["relay", "ledger"]);
        const workspace = yield* connected(both);
        const memory = fixture();
        yield* filled(memory, both, workspace, ["acme/relay", "acme/ledger"]);
        const before = memory.state.commands.length;

        assert.equal(yield* pruned(memory, installationOf(7204, ["relay"]), workspace), true);

        const ran = memory.state.commands.slice(before);
        assert.deepEqual(syncedOf(ran), []);
        assert.deepEqual(
          ran.filter(isPrune).map((each) => each.ask.env?.[VARIABLE.KEEP]),
          ["acme/relay"],
        );
        assert.deepEqual(yield* workspaceDriveRepositories(workspace.workspaceId), ["acme/relay"]);
      }),
  );
});
