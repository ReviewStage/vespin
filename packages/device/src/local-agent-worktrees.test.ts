import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodeHttpClient,
  NodePath,
} from "@effect/platform-node";
import { it } from "@effect/vitest";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  type DeviceAgentLine,
  deviceAgentLayoutIn,
} from "@repo/features/device-agent-wire";
import { Environment, LocalAgentPlatform, Reporter } from "@repo/host/seams";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { ConfigProvider, Deferred, Effect, Layer, Stream } from "effect";
import { composeLocalAgents } from "./compose-local-agents.js";
import { answeredLocalAgentRequest } from "./local-agent-requests.js";
import { freshFileWritten } from "./node/fresh-file.js";
import {
  agentSnapshotScript,
  agentWorktreeScript,
  cloneFolder,
  isWorktreeOf,
  repositoryReachedScript,
  worktreesRoot,
} from "./node/open-on-mac.js";
import { fakeClis } from "./testing/fake-clis.js";

const AGENT_ID = "6f1c2a4e-0b7d-4c55-9a3e-2d8f61b0c9a1";
const LAUNCH_ID = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const DISCARD_ID = "7c6d5e4f-3a2b-4c1d-9e8f-0a1b2c3d4e5f";

const RELAY = "Acme/Relay";
const API = "Acme/Api";
const UNREACHED = "Acme/Vault";

const GIT_ENVIRONMENT = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@app.test",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@app.test",
};

function git(folder: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: folder, env: GIT_ENVIRONMENT, encoding: "utf8" }).trim();
}

function originUnder(root: string, repository: string): string {
  return path.join(root, "origins", repository);
}

function madeOrigin(root: string, repository: string): void {
  const origin = originUnder(root, repository);
  mkdirSync(origin, { recursive: true });
  git(origin, ["init", "--quiet", "--initial-branch=main"]);
  git(origin, ["config", "uploadpack.allowFilter", "true"]);
  writeFileSync(path.join(origin, "README.md"), `${repository}\n`);
  git(origin, ["add", "--all"]);
  git(origin, ["commit", "--quiet", "-m", "first"]);
}

const stoodUp = (holds: () => boolean) =>
  Effect.gen(function* () {
    while (!holds()) yield* Effect.sleep("20 millis");
  }).pipe(Effect.timeout("20 seconds"));

const launchLine = (folder: string): DeviceAgentLine => ({
  id: LAUNCH_ID,
  agentId: AGENT_ID,
  seq: 1,
  kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
  payload: {
    checkoutPath: `${folder}/acme/relay`,
    repository: RELAY,
    startBranch: "main",
    firstSequence: 0,
    identity: { name: "Ada Lovelace", email: "ada@app.test" },
    workspace: {
      cwd: folder,
      repositories: [RELAY, API, UNREACHED].map((repository) => ({ repository, branch: "main" })),
    },
  },
});

const DISCARD: DeviceAgentLine = {
  id: DISCARD_ID,
  agentId: AGENT_ID,
  seq: 2,
  kind: DEVICE_AGENT_LINE_KIND.DISCARD,
  payload: {},
};

it.live(
  "an agent starts above a worktree of each repository its machine reaches, and its discard keeps each one's unsaved work in that repository's clone, leaving a worktree it made itself out",
  () =>
    Effect.gen(function* () {
      const root = realpathSync(yield* temporaryDirectoryScoped("agent-worktrees-"));
      const home = path.join(root, "home");
      const folder = path.join(home, ".vespin/agents", AGENT_ID);
      const startedIn = path.join(root, "started-in");
      const runner = path.join(root, "runner");
      mkdirSync(home);
      writeFileSync(runner, `#!/bin/sh\npwd > ${startedIn}\n`, { mode: 0o700 });
      madeOrigin(root, RELAY);
      madeOrigin(root, API);

      const discarding = yield* Deferred.make<void>();
      const settled: string[] = [];
      const reported: string[] = [];
      const lines = [launchLine(folder), DISCARD];
      let read = 0;

      const platform = Layer.succeed(LocalAgentPlatform, {
        launch: ({ node }) => ({ command: node, args: [], env: GIT_ENVIRONMENT }),
        tools: { node: runner, claude: "/opt/claude", codex: "/opt/codex" },
        clis: fakeClis(),
        runnerBundle: "/opt/agent-runner.mjs",
        runnerEnv: {},
        tempFolder: path.join(root, "tmp"),
        deviceName: "Studio",
        deviceMachine: {},
        devicePlatform: DEVICE_PLATFORM.DARWIN,
        deviceArch: DEVICE_ARCH.ARM64,
        deviceCapabilities: [],
        worktreeScript: ({ repository, worktree, agentId, branch }) =>
          agentWorktreeScript({
            repository,
            clone: cloneFolder(worktreesRoot(home), repository),
            worktree,
            agentId,
            branch,
            remote: originUnder(root, repository),
          }),
        snapshotScript: agentSnapshotScript,
        isWorktreeOf,
        repositoryReachedScript: (repository) =>
          repositoryReachedScript({ repository, remote: originUnder(root, repository) }),
        freshFile: freshFileWritten,
      });

      const composer = yield* composeLocalAgents({
        kernel: { stateRoot: path.join(root, "state"), createId: () => LAUNCH_ID },
        deviceId: "device-1",
        switchedOn: Stream.make(true),
        client: {
          register: () => Effect.succeed(true),
          beat: () => Effect.succeed({ openLaunches: [] }),
          lines: () =>
            Effect.suspend(() => {
              const line = lines[read++];

              if (line === undefined) return Effect.never;

              return Effect.as(line === DISCARD ? Deferred.await(discarding) : Effect.void, [line]);
            }),
          claimLine: (_deviceId, id) =>
            Effect.succeed(
              id === DISCARD_ID
                ? { line: DISCARD }
                : { line: launchLine(folder), secrets: { env: {}, stdin: "{}\n" } },
            ),
          lineStep: () => Effect.succeed(true),
          settleLine: (_deviceId, id) =>
            Effect.sync(() => {
              settled.push(id);

              return true;
            }),
          requests: () => Effect.never,
          claimRequest: () => Effect.succeed({ claimed: false as const }),
          answerRequest: () => Effect.succeed(true),
        },
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            platform,
            Layer.succeed(
              Environment,
              ConfigProvider.fromEnvRecord({
                HOME: home,
                SHELL: "/bin/bash",
                PATH: GIT_ENVIRONMENT.PATH,
              }),
            ),
            Layer.succeed(Reporter, { report: (line) => void reported.push(line) }),
          ),
        ),
      );

      yield* composer.lifetime;
      const relay = path.join(folder, "acme/relay");
      const api = path.join(folder, "acme/api");
      yield* stoodUp(
        () =>
          existsSync(startedIn) &&
          existsSync(path.join(api, ".git")) &&
          reported.length > 0 &&
          settled.includes(LAUNCH_ID),
      );

      assert.equal(readFileSync(startedIn, "utf8").trim(), folder);
      assert.equal(git(relay, ["config", "user.email"]), "ada@app.test");
      assert.equal(existsSync(path.join(folder, "acme/vault")), false);
      assert.match(reported.join("\n"), /not reached on this machine's own GitHub sign-in/u);

      const madeItself = path.join(folder, "acme/relay-feature");
      git(relay, ["worktree", "add", "--quiet", "--detach", madeItself]);
      writeFileSync(path.join(relay, "notes.txt"), "relay's\n");
      writeFileSync(path.join(api, "notes.txt"), "api's\n");
      writeFileSync(path.join(madeItself, "notes.txt"), "the feature's\n");

      const diffed = yield* answeredLocalAgentRequest(
        deviceAgentLayoutIn(
          { agentsFolder: path.dirname(folder), tempFolder: root, attachmentsFolder: root },
          AGENT_ID,
        ),
        [home],
        { env: GIT_ENVIRONMENT, gh: "/opt/gh" },
        {
          kind: DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT,
          args: { from: git(relay, ["rev-parse", "HEAD"]), to: null, repository: RELAY },
        },
      );

      assert.ok("diff" in diffed);
      assert.match(diffed.diff, /relay's/u);
      yield* Deferred.succeed(discarding, undefined);
      yield* stoodUp(() => settled.includes(DISCARD_ID));

      const archived = (repository: string) =>
        git(cloneFolder(worktreesRoot(home), repository), [
          "show",
          `refs/vespin/archive/${AGENT_ID}:notes.txt`,
        ]);

      const standing = (repository: string) =>
        git(cloneFolder(worktreesRoot(home), repository), ["worktree", "list"]).split("\n").length;

      assert.deepEqual([archived(RELAY), archived(API)], ["relay's", "api's"]);
      assert.deepEqual([standing(RELAY), standing(API)], [1, 1]);
      assert.equal(existsSync(folder), false);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          NodeChildProcessSpawner.layer.pipe(
            Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
          ),
          NodeHttpClient.layerUndici,
        ),
      ),
    ),
  30_000,
);
