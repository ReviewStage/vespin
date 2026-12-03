/**
 * repository-shell.test.ts -- a workspace drive's batch sync keeps each repository it cloned when another outlasts its bound.
 *
 * The sandbox is a double at the `RepositorySandbox` boundary: one
 * repository's clone lands at once, the other's never ends, as a very large
 * repository's full clone outlasts its bound. Synthetic repositories
 * and tokens throughout.
 */

import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Fiber, Redacted } from "effect";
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

it.effect(
  "a repository that outlasts its bound fails alone, and every clone that landed is kept",
  () =>
    Effect.gen(function* () {
      const landed: string[] = [];

      const sync = yield* Effect.forkChild(
        syncedWorkspaceRepositories(sandbox, [syncOf(FAST), syncOf(SLOW)], (folder) =>
          Effect.sync(() => void landed.push(folder)),
        ),
      );

      yield* TestClock.adjust("10 minutes");
      const failed = yield* Fiber.join(sync);

      expect(failed).toEqual([SLOW]);
      expect(landed).toEqual([FAST]);
    }),
);
