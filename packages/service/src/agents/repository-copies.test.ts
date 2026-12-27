import { execFile, spawn } from "node:child_process";
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import type { SandboxFileBytes } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { expect } from "vitest";
import { pastCredentialFolder, readiesCredentialFolder } from "../testing/credential-folder.js";
import type { SandboxCredential } from "./github-credential.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  copiesStarted,
  copyCredentialsWritten,
  copyProgress,
  type RepositoryCopy,
} from "./repository-copies.js";

const run = promisify(execFile);

const SANDBOX = "copy-sandbox";

const AGENT_OWNED = "agent-owned";

const OWNER_DROPPED = [
  "#!/usr/bin/env bash",
  "set -eu",
  'kept=() owner=""',
  'while [ "$#" -gt 0 ]; do',
  '  case "$1" in',
  '    -o) owner="$2"; shift 2 ;;',
  '    *) kept+=("$1"); shift ;;',
  "  esac",
  "done",
  'PATH="${PATH#*:}" install "${kept[@]}"',
  '[ -n "$owner" ] || exit 0',
  "skip=0",
  'for each in "${kept[@]}"; do',
  '  if [ "$skip" = 1 ]; then skip=0; continue; fi',
  '  case "$each" in -m) skip=1 ;; -*) ;; *) printf "%s\\n" "$each" >> "$APP_AGENT_OWNED" ;; esac',
  "done",
].join("\n");

function under(root: string, path: string): string {
  return join(root, path);
}

function placedArgs(root: string, args: readonly string[]): string[] {
  return args.map((arg) =>
    arg.startsWith("/") ? under(root, arg) : arg.replaceAll("/seed/", `${under(root, "/seed")}/`),
  );
}

async function agentOwned(root: string): Promise<ReadonlySet<string>> {
  const listed = await readFile(join(root, AGENT_OWNED), "utf8").catch(() => "");

  return new Set(listed.split("\n").filter((line) => line !== ""));
}

async function nearestFolder(path: string): Promise<string> {
  const folder = dirname(path);

  return (await stat(folder).catch(() => undefined)) === undefined || folder === path
    ? nearestFolder(folder)
    : folder;
}

function ownerSplitFiles(root: string): SandboxFileBytes {
  return {
    stage: () => Promise.reject(new Error("a repository copy stages no files")),
    write: async (_instance, files) => {
      for (const file of files) {
        const path = under(root, file.path);

        if ((await agentOwned(root)).has(await nearestFolder(path))) {
          throw Object.assign(new Error(`permission denied writing ${file.path}`), {
            status: 403,
          });
        }

        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, file.contents);
        await chmod(path, file.mode);
      }
    },
    read: async () => undefined,
  };
}

interface LocalSandboxQuirks {
  readonly refused?: boolean;
  readonly envFirstLineOnly?: boolean;
  readonly manifestLost?: boolean;
  readonly launcherUmask?: string;
}

function execEnv(env: Readonly<Record<string, string>> | undefined, quirks: LocalSandboxQuirks) {
  if (env === undefined || quirks.envFirstLineOnly !== true) return env;

  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => [name, value.split("\n")[0] ?? ""]),
  );
}

function localSandbox(root: string, quirks: LocalSandboxQuirks = {}) {
  const ends: Promise<void>[] = [];
  const bin = join(root, "bin");

  const sandbox = memorySandbox(
    {
      run: async (command) => {
        const ask = pastCredentialFolder(command.ask);

        if (ask.command === "sudo") {
          if (quirks.refused === true && ask.args.includes("placed")) {
            return { exitCode: 1, stdout: "", stderr: "sudo: a password is required" };
          }

          await mkdir(bin, { recursive: true });
          await writeFile(join(bin, "install"), OWNER_DROPPED, { mode: 0o755 });
          await writeFile(join(bin, "chown"), "#!/bin/sh\n", { mode: 0o755 });
          const [shell, flag, script, name, ...rest] = ask.args.slice(1);

          const ran = await run(
            shell ?? "",
            [flag ?? "", script ?? "", name ?? "", ...placedArgs(root, rest)],
            {
              env: {
                ...process.env,
                ...ask.env,
                PATH: `${bin}:${process.env.PATH ?? ""}`,
                APP_AGENT_OWNED: join(root, AGENT_OWNED),
              },
            },
          );

          return { exitCode: 0, stdout: ran.stdout, stderr: ran.stderr };
        }

        const [script, name, ...rest] = ask.args.slice(1);

        const ran = await run("bash", ["-c", script ?? "", name ?? "", ...placedArgs(root, rest)], {
          cwd: under(root, ask.cwd ?? "/"),
          env: { ...process.env, ...ask.env },
        });

        return { exitCode: 0, stdout: ran.stdout, stderr: ran.stderr };
      },
      start: async (command) => {
        const ask = pastCredentialFolder(command.ask);
        const [script, name, ...rest] = ask.args.slice(1);
        const placed = placedArgs(root, rest);

        if (quirks.manifestLost === true) {
          await rm(join(placed[0] ?? "", "manifest"), { force: true });
        }

        ends.push(
          new Promise<void>((resolve, reject) => {
            const launched =
              quirks.launcherUmask === undefined
                ? ["bash", "-c", script ?? "", name ?? "", ...placed]
                : [
                    "sh",
                    "-c",
                    `umask ${quirks.launcherUmask}; exec "$0" "$@"`,
                    "bash",
                    "-c",
                    script ?? "",
                    name ?? "",
                    ...placed,
                  ];

            spawn(launched[0] ?? "", launched.slice(1), {
              cwd: under(root, ask.cwd ?? "/"),
              env: { ...process.env, ...execEnv(ask.env, quirks) },
              stdio: "ignore",
            })
              .on("error", reject)
              .on("exit", () => resolve());
          }),
        );
      },
    },
    { files: ownerSplitFiles(root) },
  );

  const target = sandbox.stand({ name: SANDBOX });

  return {
    api: sandbox.service,
    target: { name: target.name, running: target.running },
    ended: Effect.promise(() => Promise.all(ends)),
  };
}

const bareRepository = (root: string, name: string) =>
  Effect.promise(async () => {
    const work = join(root, "sources", name);
    const bare = join(root, "remotes", `${name}.git`);
    await mkdir(work, { recursive: true });
    await run("git", ["init", "--quiet", "--initial-branch=main", work]);
    await writeFile(join(work, "README.md"), `${name}\n`);
    await run("git", ["-C", work, "add", "README.md"]);
    await run("git", [
      "-C",
      work,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.com",
      "commit",
      "--quiet",
      "-m",
      "first",
    ]);
    await run("git", ["clone", "--quiet", "--bare", work, bare]);

    return `file://${bare}`;
  });

it.effect(
  "a copy lands every repository it reaches at its folder, says why one it could not reach failed, and leaves a folder that already holds a repository as it stands",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      yield* Effect.promise(() =>
        mkdir(join(root, "workspace", "acme", "kept", ".git"), { recursive: true }),
      );
      yield* Effect.promise(() =>
        writeFile(join(root, "workspace", "acme", "kept", "mark"), "untouched"),
      );
      const sandbox = localSandbox(root);

      const copies: readonly RepositoryCopy[] = [
        { folder: "acme/relay", url: yield* bareRepository(root, "relay"), branch: "main" },
        { folder: "acme/beacon", url: yield* bareRepository(root, "beacon"), branch: "main" },
        { folder: "acme/gone", url: `file://${join(root, "remotes", "gone.git")}`, branch: "main" },
        { folder: "acme/kept", url: `file://${join(root, "remotes", "kept.git")}`, branch: "main" },
      ];

      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies, [], COPY_HELD.KEEP);
      yield* sandbox.ended;
      const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1");

      expect(progress.state).toBe(COPY_STATE.DONE);
      expect(
        progress.outcomes
          .map(({ folder, outcome }) => ({ folder, outcome }))
          .sort((one, other) => one.folder.localeCompare(other.folder)),
      ).toEqual([
        { folder: "acme/beacon", outcome: COPY_OUTCOME.LANDED },
        { folder: "acme/gone", outcome: COPY_OUTCOME.FAILED },
        { folder: "acme/kept", outcome: COPY_OUTCOME.LANDED },
        { folder: "acme/relay", outcome: COPY_OUTCOME.LANDED },
      ]);
      expect(progress.outcomes.find((each) => each.folder === "acme/gone")?.reason).toMatch(
        /does not appear to be a git repository|not found|unable/iu,
      );
      expect(
        yield* Effect.promise(() =>
          readFile(join(root, "workspace", ".agent", "copy-failed", "acme", "gone"), "utf8"),
        ),
      ).toMatch(/does not appear to be a git repository|not found|unable/iu);
      expect(
        yield* Effect.promise(() =>
          readFile(join(root, "workspace", "acme", "relay", "README.md"), "utf8"),
        ),
      ).toBe("relay\n");
      expect(
        yield* Effect.promise(() =>
          readFile(join(root, "workspace", "acme", "kept", "mark"), "utf8"),
        ),
      ).toBe("untouched");
    }),
);

it.effect(
  "a copy takes a repository the seed beside the workspace holds from there, brought up to its branch on origin",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const url = yield* bareRepository(root, "relay");
      const held = join(root, "seed", "acme", "relay");
      const landed = join(root, "workspace", "acme", "relay");
      const source = join(root, "sources", "relay");
      const bare = join(root, "remotes", "relay.git");

      yield* Effect.promise(async () => {
        await mkdir(join(root, "workspace"), { recursive: true });
        await run("git", ["clone", "--quiet", "--single-branch", url, held]);
        await run("git", ["-C", held, "config", "fixture.from", "seed"]);
        await run("git", ["-C", source, "checkout", "--quiet", "-b", "release"]);
        await writeFile(join(source, "README.md"), "released\n");
        await run("git", [
          "-C",
          source,
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@example.com",
          "commit",
          "--quiet",
          "-am",
          "second",
        ]);
        await run("git", ["-C", source, "push", "--quiet", bare, "release"]);
      });

      const sandbox = localSandbox(root);
      const copies: readonly RepositoryCopy[] = [{ folder: "acme/relay", url, branch: "release" }];
      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies, [], COPY_HELD.KEEP);
      yield* sandbox.ended;
      const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1");

      const read = (...args: string[]) =>
        Effect.promise(async () => (await run("git", ["-C", landed, ...args])).stdout.trim());

      expect({
        outcomes: progress.outcomes.map(({ outcome }) => outcome),
        from: yield* read("config", "fixture.from"),
        branch: yield* read("rev-parse", "--abbrev-ref", "HEAD"),
        status: yield* read("status", "--porcelain"),
        readme: yield* Effect.promise(() => readFile(join(landed, "README.md"), "utf8")),
      }).toEqual({
        outcomes: [COPY_OUTCOME.LANDED],
        from: "seed",
        branch: "release",
        status: "",
        readme: "released\n",
      });
    }),
);

it.effect(
  "a copy lands every repository on a sandbox whose exec env keeps only the first line of each value",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      yield* Effect.promise(() => mkdir(join(root, "workspace"), { recursive: true }));
      const sandbox = localSandbox(root, { envFirstLineOnly: true });

      const copies: readonly RepositoryCopy[] = [
        { folder: "acme/relay", url: yield* bareRepository(root, "relay"), branch: "main" },
        { folder: "acme/beacon", url: yield* bareRepository(root, "beacon"), branch: "main" },
      ];

      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies, [], COPY_HELD.REFRESH);
      yield* sandbox.ended;
      const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1");

      expect({
        state: progress.state,
        outcomes: progress.outcomes
          .map(({ folder, outcome }) => ({ folder, outcome }))
          .sort((one, other) => one.folder.localeCompare(other.folder)),
      }).toEqual({
        state: COPY_STATE.DONE,
        outcomes: [
          { folder: "acme/beacon", outcome: COPY_OUTCOME.LANDED },
          { folder: "acme/relay", outcome: COPY_OUTCOME.LANDED },
        ],
      });
    }),
);

it.effect(
  "a copy launched under a private umask leaves its outcomes and owner readable to a progress reader of another user",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      yield* Effect.promise(() => mkdir(join(root, "workspace"), { recursive: true }));
      const sandbox = localSandbox(root, { launcherUmask: "077" });

      const copies: readonly RepositoryCopy[] = [
        { folder: "acme/relay", url: yield* bareRepository(root, "relay"), branch: "main" },
      ];

      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies, [], COPY_HELD.REFRESH);
      yield* sandbox.ended;
      const run = join(root, "tmp", "vespin-copies", "run-1");

      const othersRead = (path: string) =>
        Effect.promise(() => stat(path).then((each) => (each.mode & 0o005) === 0o005));

      expect({
        outcomes: yield* othersRead(join(run, "outcomes")),
        owner: yield* othersRead(join(run, "lock")),
      }).toEqual({ outcomes: true, owner: true });
    }),
);

it.effect.runIf(process.platform === "linux")(
  "a copy whose owner lives on as a user the progress reader cannot signal reads as running, never dead",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const run = join(root, "tmp", "vespin-copies", "run-1");
      yield* Effect.promise(async () => {
        await mkdir(join(run, "lock"), { recursive: true });
        await mkdir(join(run, "outcomes"), { recursive: true });
        await writeFile(join(run, "manifest"), "acme/relay\tfile:///unused\tmain\n");
        await writeFile(join(run, "lock", "pid"), "1\n");
      });
      const sandbox = localSandbox(root);

      const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1");

      expect(progress.state).toBe(COPY_STATE.RUNNING);
    }),
);

it.effect("a copy that could not read its repositories reads as dead, never done", (t) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
    yield* Effect.promise(() => mkdir(join(root, "workspace"), { recursive: true }));
    const sandbox = localSandbox(root, { manifestLost: true });

    const copies: readonly RepositoryCopy[] = [
      { folder: "acme/relay", url: yield* bareRepository(root, "relay"), branch: "main" },
    ];

    yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies, [], COPY_HELD.REFRESH);
    yield* sandbox.ended;
    const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1");

    expect({ state: progress.state, outcomes: progress.outcomes }).toEqual({
      state: COPY_STATE.DEAD,
      outcomes: [],
    });
  }),
);

it.effect(
  "a drive's refresh moves a held copy to its branch's newest commit, from the address it is handed now",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const url = yield* bareRepository(root, "relay");
      const copies: readonly RepositoryCopy[] = [{ folder: "acme/relay", url, branch: "main" }];
      yield* Effect.promise(() => mkdir(join(root, "workspace"), { recursive: true }));
      const first = localSandbox(root);
      yield* copiesStarted(first.api, first.target, "run-1", copies, [], COPY_HELD.REFRESH);
      yield* first.ended;

      const held = join(root, "workspace", "acme", "relay");
      yield* Effect.promise(() =>
        run("git", ["-C", held, "remote", "set-url", "origin", "file:///moved"]),
      );
      const work = join(root, "sources", "relay");
      yield* Effect.promise(async () => {
        await writeFile(join(work, "README.md"), "relay, later\n");
        await run("git", [
          "-C",
          work,
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@example.com",
          "commit",
          "--quiet",
          "-am",
          "later",
        ]);
        await run("git", [
          "-C",
          work,
          "push",
          "--quiet",
          join(root, "remotes", "relay.git"),
          "main",
        ]);
      });

      const second = localSandbox(root);
      yield* copiesStarted(second.api, second.target, "run-2", copies, [], COPY_HELD.REFRESH);
      yield* second.ended;
      const progress = yield* copyProgress(second.api, second.target, "run-2");

      expect(progress.outcomes.map(({ outcome }) => outcome)).toEqual([COPY_OUTCOME.LANDED]);
      expect(yield* Effect.promise(() => readFile(join(held, "README.md"), "utf8"))).toBe(
        "relay, later\n",
      );
    }),
);

it.effect(
  "once the run folders belong to the agent user, renewing a round's credentials and starting the next round still place their files",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const url = yield* bareRepository(root, "relay");
      const copies: readonly RepositoryCopy[] = [{ folder: "acme/relay", url, branch: "main" }];

      const credentials: readonly SandboxCredential[] = [
        {
          token: Redacted.make("fixture-token"),
          fullName: "acme/relay",
          access: { kind: GITHUB_ACCESS.APP },
        },
      ];

      yield* Effect.promise(() => mkdir(join(root, "seed"), { recursive: true }));
      const sandbox = localSandbox(root);
      const seed = "/seed";

      yield* copiesStarted(
        sandbox.api,
        sandbox.target,
        "run-1",
        copies,
        credentials,
        COPY_HELD.REFRESH,
        seed,
      );
      yield* sandbox.ended;
      yield* copyCredentialsWritten(sandbox.api, sandbox.target, "run-1", credentials);
      yield* copiesStarted(
        sandbox.api,
        sandbox.target,
        "run-2",
        copies,
        credentials,
        COPY_HELD.REFRESH,
        seed,
      );
      yield* sandbox.ended;
      const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-2");

      const placed = join(
        root,
        "run/vespin/credentials/agent/vespin-copies/run-2/credentials.gitconfig",
      );

      expect(progress.outcomes.map(({ outcome }) => outcome)).toEqual([COPY_OUTCOME.LANDED]);
      expect((yield* Effect.promise(() => stat(placed))).mode & 0o777).toBe(0o600);
      expect(yield* Effect.promise(() => readFile(placed, "utf8"))).toContain("acme/relay");
    }),
);

it.effect(
  "a copy whose files were uploaded but never placed leaves no staged credentials behind",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const sandbox = localSandbox(root, { refused: true });

      const credentials: readonly SandboxCredential[] = [
        {
          token: Redacted.make("fixture-token"),
          fullName: "acme/relay",
          access: { kind: GITHUB_ACCESS.APP },
        },
      ];

      const failed = yield* Effect.flip(
        copiesStarted(
          sandbox.api,
          sandbox.target,
          "run-1",
          [{ folder: "acme/relay", url: "file:///unused", branch: "main" }],
          credentials,
          COPY_HELD.REFRESH,
        ),
      );

      const staged = join(root, "dev/shm/vespin-copies-staged/run-1/credentials.gitconfig");

      expect(failed._tag).toBe("SandboxUnavailable");
      expect(
        yield* Effect.promise(() =>
          stat(staged).then(
            () => true,
            () => false,
          ),
        ),
      ).toBe(false);
    }),
);

it.effect(
  "a copy's credentials are not staged on a sandbox whose swap could not be turned off",
  () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({
        run: async ({ ask }) => ({
          exitCode: readiesCredentialFolder(ask) ? 97 : 0,
          stdout: "",
          stderr: "swap is still on",
        }),
      });

      const target = sandbox.stand({ name: SANDBOX });

      const failed = yield* Effect.flip(
        copyCredentialsWritten(
          sandbox.service,
          { name: target.name, running: target.running },
          "run-1",
          [
            {
              token: Redacted.make("fixture-token"),
              fullName: "acme/relay",
              access: { kind: GITHUB_ACCESS.APP },
            },
          ],
        ),
      );

      expect(failed._tag).toBe("SandboxUnavailable");
      expect(sandbox.state.files).toEqual([]);
    }),
);

it.effect(
  "starting a copy and renewing credentials for hundreds of repositories keeps command env within OS exec limits",
  () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({
        run: async (command) => {
          await run("true", command.ask.args, {
            env: { ...process.env, ...command.ask.env },
          });

          return { exitCode: 0, stdout: "", stderr: "" };
        },
        start: async (command) => {
          await run("true", command.ask.args, {
            env: { ...process.env, ...command.ask.env },
          });
        },
      });

      const target = sandbox.stand({ name: SANDBOX });
      const running = { name: target.name, running: target.running };
      const count = 1600;

      const copies: readonly RepositoryCopy[] = Array.from({ length: count }, (_, index) => ({
        folder: `acme/repository-with-a-long-name-${index}`,
        url: `https://github.com/acme/repository-with-a-long-name-${index}.git`,
        branch: "main",
      }));

      const credentials: readonly SandboxCredential[] = Array.from(
        { length: count },
        (_, index) => ({
          token: Redacted.make(`ghs_${String(index).padStart(36, "0")}`),
          fullName: `acme/repository-with-a-long-name-${index}`,
          access: { kind: GITHUB_ACCESS.APP },
        }),
      );

      yield* copiesStarted(
        sandbox.service,
        running,
        "run-large",
        copies,
        credentials,
        COPY_HELD.REFRESH,
      );
      yield* copyCredentialsWritten(sandbox.service, running, "run-large", credentials);

      const manifest = sandbox.state.files.find(
        ({ file }) => file.path === "/dev/shm/vespin-copies-staged/run-large/manifest",
      );

      const stagedCredentials = sandbox.state.files.find(
        ({ file }) => file.path === "/dev/shm/vespin-copies-staged/run-large/credentials.gitconfig",
      );

      expect(manifest).toBeDefined();
      expect(new TextDecoder().decode(manifest?.file.contents).trim().split("\n")).toHaveLength(
        count,
      );
      expect(stagedCredentials).toBeDefined();
      expect(stagedCredentials?.file.mode).toBe(0o600);
      expect(new TextDecoder().decode(stagedCredentials?.file.contents)).toContain(
        `https://github.com/acme/repository-with-a-long-name-${count - 1}.git`,
      );
    }),
);

it.effect(
  "a copy of the agent's own repository lands its start branch, or the default branch where that is gone, inside the working folder the runner stands in, and marks a failed clone",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const checkout = join(root, "workspace", "repository");
      yield* Effect.promise(() => mkdir(checkout, { recursive: true }));
      const before = yield* Effect.promise(() => stat(checkout));
      const sandbox = localSandbox(root);

      const landed: readonly RepositoryCopy[] = [
        {
          folder: "acme/relay",
          url: yield* bareRepository(root, "relay"),
          branch: "agent/merged-base",
          checkout: { into: "repository", recordedAs: "Acme/Relay", fallback: "main" },
        },
      ];

      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", landed, [], COPY_HELD.KEEP);
      yield* sandbox.ended;
      const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1");
      const workspace = join(root, "workspace");

      expect({
        outcomes: progress.outcomes.map(({ folder, outcome }) => ({ folder, outcome })),
        sameFolder: (yield* Effect.promise(() => stat(checkout))).ino === before.ino,
        readme: yield* Effect.promise(() => readFile(join(checkout, "README.md"), "utf8")),
        branch: (yield* Effect.promise(() =>
          run("git", ["-C", checkout, "rev-parse", "--abbrev-ref", "HEAD"]),
        )).stdout.trim(),
        status: (yield* Effect.promise(() => run("git", ["-C", checkout, "status", "--porcelain"])))
          .stdout,
        linked: yield* Effect.promise(() => readlink(join(workspace, "acme", "relay"))),
        recorded: yield* Effect.promise(() =>
          readFile(join(workspace, ".agent", "repository"), "utf8"),
        ),
      }).toEqual({
        outcomes: [{ folder: "acme/relay", outcome: COPY_OUTCOME.LANDED }],
        sameFolder: true,
        readme: "relay\n",
        branch: "main",
        status: "",
        linked: checkout,
        recorded: "Acme/Relay",
      });

      yield* Effect.promise(() => rm(join(workspace, "acme", "relay")));
      const again = localSandbox(root);
      yield* copiesStarted(again.api, again.target, "run-3", landed, [], COPY_HELD.KEEP);
      yield* again.ended;
      const held = yield* copyProgress(again.api, again.target, "run-3");

      expect({
        outcomes: held.outcomes.map(({ folder, outcome }) => ({ folder, outcome })),
        linked: yield* Effect.promise(() => readlink(join(workspace, "acme", "relay"))),
      }).toEqual({
        outcomes: [{ folder: "acme/relay", outcome: COPY_OUTCOME.LANDED }],
        linked: checkout,
      });

      yield* Effect.promise(() => rm(checkout, { recursive: true }));

      const failed: readonly RepositoryCopy[] = [
        {
          folder: "acme/gone",
          url: `file://${join(root, "remotes", "gone.git")}`,
          branch: "main",
          checkout: { into: "repository", recordedAs: "acme/gone", fallback: "main" },
        },
      ];

      const second = localSandbox(root);
      yield* copiesStarted(second.api, second.target, "run-2", failed, [], COPY_HELD.KEEP);
      yield* second.ended;
      const unreached = yield* copyProgress(second.api, second.target, "run-2");

      expect({
        outcomes: unreached.outcomes.map(({ folder, outcome }) => ({ folder, outcome })),
        marked: yield* Effect.promise(() =>
          stat(join(workspace, ".agent", "checkout-failed")).then(() => true),
        ),
      }).toEqual({
        outcomes: [{ folder: "acme/gone", outcome: COPY_OUTCOME.FAILED }],
        marked: true,
      });
    }),
);

it.effect(
  "a copy of the agent's own repository into its own folder lands there with nothing linked, and marks a failed clone by that folder",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
      const workspace = join(root, "workspace");
      yield* Effect.promise(() => mkdir(join(workspace, "acme", "relay"), { recursive: true }));
      const sandbox = localSandbox(root);

      const copies: readonly RepositoryCopy[] = [
        {
          folder: "acme/relay",
          url: yield* bareRepository(root, "relay"),
          branch: "main",
          checkout: { into: "acme/relay", recordedAs: "Acme/Relay", fallback: "main" },
        },
        {
          folder: "acme/gone",
          url: `file://${join(root, "remotes", "gone.git")}`,
          branch: "main",
          checkout: { into: "acme/gone", recordedAs: "Acme/Gone", fallback: "main" },
        },
      ];

      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies, [], COPY_HELD.KEEP);
      yield* sandbox.ended;
      const own = yield* Effect.promise(() => lstat(join(workspace, "acme", "relay")));

      expect({
        folder: own.isDirectory(),
        readme: yield* Effect.promise(() =>
          readFile(join(workspace, "acme", "relay", "README.md"), "utf8"),
        ),
        marked: yield* Effect.promise(() =>
          stat(join(workspace, ".agent", "copy-failed", "acme", "gone")).then(() => true),
        ),
        top: (yield* Effect.promise(() => readdir(workspace))).sort(),
      }).toEqual({ folder: true, readme: "relay\n", marked: true, top: [".agent", "acme"] });
    }),
);

it.effect("a copy into another root reads its progress from the clones growing there", (t) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => temporaryDirectory(t, "copies-"));
    const partial = join(root, "seed", "acme", "relay.copying");
    const runFolder = join(root, "tmp", "vespin-copies", "run-1");
    yield* Effect.promise(async () => {
      await mkdir(partial, { recursive: true });
      await mkdir(runFolder, { recursive: true });
      await writeFile(join(partial, "pack"), Buffer.alloc(64 * 1024, 1));
      await writeFile(join(runFolder, "manifest"), "acme/relay\turl\tmain\n");
    });
    const sandbox = localSandbox(root);

    const progress = yield* copyProgress(sandbox.api, sandbox.target, "run-1", "/seed");

    expect(progress.copyingKib).toBeGreaterThanOrEqual(64);
  }),
);
