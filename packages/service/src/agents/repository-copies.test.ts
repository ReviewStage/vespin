import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MEMORY_CALL, memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { expect } from "vitest";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  copiesStarted,
  copyProgress,
  type RepositoryCopy,
} from "./repository-copies.js";

const run = promisify(execFile);

const SANDBOX = "copy-sandbox";

const COMMAND_ENV_BYTES = 32_768;

const BAD_REQUEST = 400;

function under(root: string, path: string): string {
  return join(root, path);
}

function localSandbox(root: string) {
  const ends: Promise<void>[] = [];

  const sandbox = memorySandbox({
    run: async (command) => {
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
          for (const { file } of sandbox.state.files) {
            await mkdir(dirname(under(root, file.path)), { recursive: true });
            await writeFile(under(root, file.path), file.contents);
          }

          const [script, name, ...rest] = command.ask.args.slice(1);

          await new Promise<void>((resolve) => {
            spawn(
              "bash",
              ["-c", script ?? "", name ?? "", ...rest.map((arg) => under(root, arg))],
              {
                cwd: under(root, command.ask.cwd ?? "/"),
                env: { ...process.env, ...command.ask.env },
                stdio: "ignore",
              },
            ).on("exit", () => resolve());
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
  "a copy of a workspace with hundreds of repositories hands every one its clone credentials, though the box refuses a command whose env passes 32 KiB",
  () =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({
        refuse: (call, _name, ask) =>
          (call === MEMORY_CALL.RUN || call === MEMORY_CALL.START) &&
          Buffer.byteLength(Object.entries(ask?.env ?? {}).join("")) > COMMAND_ENV_BYTES
            ? { status: BAD_REQUEST, message: "request entity too large" }
            : undefined,
      });

      const target = sandbox.stand({ name: SANDBOX });
      const repositories = Array.from({ length: 300 }, (_, index) => `acme/repository-${index}`);
      const tokens = repositories.map((_, index) => `clone-token-${index}`);

      yield* copiesStarted(
        sandbox.service,
        { name: target.name, running: target.running },
        "run-1",
        repositories.map((fullName) => ({
          folder: fullName,
          url: `https://github.com/${fullName}.git`,
          branch: "main",
        })),
        repositories.map((fullName, index) => ({
          fullName,
          token: Redacted.make(tokens[index] ?? ""),
          access: { kind: GITHUB_ACCESS.APP },
        })),
        COPY_HELD.KEEP,
      );

      const handed = sandbox.state.files
        .map(({ file }) => new TextDecoder().decode(file.contents))
        .join("");

      const basic = (token: string) => Buffer.from(`x-access-token:${token}`).toString("base64");

      expect(
        repositories.filter(
          (fullName, index) =>
            !handed.includes(
              `[http "https://github.com/${fullName}.git"]\n\textraheader =\n\textraheader = Authorization: Basic ${basic(tokens[index] ?? "")}\n`,
            ),
        ),
      ).toEqual([]);
      expect(
        sandbox.state.commands.filter((command) =>
          tokens.some((token) => JSON.stringify(command.ask).includes(basic(token))),
        ),
      ).toEqual([]);
    }),
);
