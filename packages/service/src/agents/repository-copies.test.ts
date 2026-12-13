import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { expect } from "vitest";
import type { RepositoryCredential } from "./github-credential.js";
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

function under(root: string, path: string): string {
  return join(root, path);
}

function localSandbox(root: string) {
  const ends: Promise<void>[] = [];

  const flushFiles = async () => {
    for (const { file } of sandbox.state.files) {
      await mkdir(dirname(under(root, file.path)), { recursive: true });
      await writeFile(under(root, file.path), file.contents);
    }
  };

  const sandbox = memorySandbox({
    run: async (command) => {
      await flushFiles();

      if (command.ask.command === "sudo") {
        await run("true", command.ask.args, {
          env: { ...process.env, ...command.ask.env },
        });
        const target = command.ask.args.at(-1);

        if (target !== undefined) {
          await mkdir(dirname(under(root, target)), { recursive: true });
        }

        return { exitCode: 0, stdout: "", stderr: "" };
      }

      const [script, name, ...rest] = command.ask.args.slice(1);

      const ran = await run(
        "bash",
        ["-c", script ?? "", name ?? "", ...rest.map((arg) => under(root, arg))],
        {
          cwd: under(root, command.ask.cwd ?? "/"),
          env: { ...process.env, ...command.ask.env },
        },
      );

      return { exitCode: 0, stdout: ran.stdout, stderr: ran.stderr };
    },
    start: (command) => {
      ends.push(
        (async () => {
          await flushFiles();

          const [script, name, ...rest] = command.ask.args.slice(1);

          await new Promise<void>((resolve, reject) => {
            spawn(
              "bash",
              ["-c", script ?? "", name ?? "", ...rest.map((arg) => under(root, arg))],
              {
                cwd: under(root, command.ask.cwd ?? "/"),
                env: { ...process.env, ...command.ask.env },
                stdio: "ignore",
              },
            )
              .on("error", reject)
              .on("exit", () => resolve());
          });
        })(),
      );
    },
  });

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

      const credentials: readonly RepositoryCredential[] = Array.from(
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
        ({ file }) => file.path === "/tmp/vespin-copies/run-large/manifest",
      );

      const stagedCredentials = sandbox.state.files.find(
        ({ file }) => file.path === "/tmp/vespin-copies/run-large/credentials.gitconfig.new",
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
