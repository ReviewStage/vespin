/**
 * repository-shell.test.ts -- a workspace drive's batch sync keeps each repository it cloned when the batch is cut off.
 *
 * The sandbox is a double at the `RepositorySandbox` boundary: one
 * repository's clone lands at once, the other's never ends, as a very large
 * repository's full clone outlasts the batch's bound. Synthetic repositories
 * and tokens throughout.
 */

import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Exit, Fiber, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { type RepositorySandbox, syncedWorkspaceRepositories } from "./repository-shell.js";

const FAST = "acme/relay";
const SLOW = "acme/monolith";

const syncOf = (fullName: string) => ({
  fullName,
  branch: "main",
  folder: fullName,
  token: Redacted.make("synthetic-token"),
  access: { kind: GITHUB_ACCESS.APP },
});

const sandbox: RepositorySandbox = {
  run: (options) =>
    options.env?.[REPOSITORY_SANDBOX_CONTRACT.VARIABLE.FOLDER] === FAST
      ? Promise.resolve({ exitCode: 0, stdout: "", stderr: "" })
      : new Promise(() => {}),
  firewall: { write: () => Effect.void },
};

it.effect("a batch cut off at its bound keeps every repository whose clone landed", () =>
  Effect.gen(function* () {
    const landed: string[] = [];

    const sync = yield* Effect.forkChild(
      syncedWorkspaceRepositories(sandbox, [syncOf(FAST), syncOf(SLOW)], (folder) =>
        Effect.sync(() => void landed.push(folder)),
      ),
    );

    yield* TestClock.adjust("10 minutes");
    const ended = yield* Fiber.await(sync);

    expect(Exit.isFailure(ended)).toBe(true);
    expect(landed).toEqual([FAST]);
  }),
);
