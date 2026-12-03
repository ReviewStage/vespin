/**
 * repository-shell.test.ts -- a workspace drive's batch sync keeps each repository it cloned when the fill cuts it off.
 *
 * The sandbox is a double at the `RepositorySandbox` boundary: one
 * repository's clone lands at once, the other's never ends, as a very large
 * repository's full clone outlasts the fill's deadline, which cuts the sync
 * off. Synthetic repositories and tokens throughout.
 */

import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Fiber, Redacted } from "effect";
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

it.effect("a sync cut off keeps every repository whose clone landed before", () =>
  Effect.gen(function* () {
    const landed: string[] = [];
    let slowStarted: () => void = () => {};

    const slowRunning = new Promise<void>((resolve) => {
      slowStarted = resolve;
    });

    const sandbox: RepositorySandbox = {
      run: (options) => {
        if (options.env?.[REPOSITORY_SANDBOX_CONTRACT.VARIABLE.FOLDER] === FAST) {
          return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" });
        }

        slowStarted();

        return new Promise(() => {});
      },
      firewall: { write: () => Effect.void },
    };

    const sync = yield* Effect.forkChild(
      syncedWorkspaceRepositories(sandbox, [syncOf(FAST), syncOf(SLOW)], (folder) =>
        Effect.sync(() => void landed.push(folder)),
      ),
    );

    yield* Effect.promise(() => slowRunning);
    yield* Effect.yieldNow;
    yield* Fiber.interrupt(sync);

    expect(landed).toEqual([FAST]);
  }),
);
