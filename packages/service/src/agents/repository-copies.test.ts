/**
 * repository-copies.test.ts -- a copy lands every repository it reaches whole at its folder, says why one it could not reach failed, and leaves a folder that already holds a repository as it stands.
 *
 * The sandbox is the in-memory one, its commands run by bash and git on this
 * machine with the sandbox's paths under the test's own directory; the
 * repositories copied are bare ones made there. Synthetic names throughout.
 */

import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect } from "effect";
import { expect } from "vitest";
import {
  COPY_OUTCOME,
  COPY_STATE,
  copiesStarted,
  copyProgress,
  type RepositoryCopy,
} from "./repository-copies.js";

const run = promisify(execFile);

const SANDBOX = "copy-sandbox";

/** A sandbox path as it stands under the test's directory. */
function under(root: string, path: string): string {
  return join(root, path);
}

/**
 * The in-memory sandbox, whose files are written and whose commands run on
 * this machine under `root`; a detached command's end is awaited through
 * `ended`, never a clock.
 */
function localSandbox(root: string) {
  const ends: Promise<void>[] = [];

  const sandbox = memorySandbox({
    run: (command) =>
      Effect.promise(async () => {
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
      }),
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

/** A bare repository under `root` with one commit on `main`, answered as the URL a copy clones it from. */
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

      yield* copiesStarted(sandbox.api, sandbox.target, "run-1", copies);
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
