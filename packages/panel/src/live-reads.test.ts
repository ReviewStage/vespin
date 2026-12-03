// @vitest-environment jsdom

/**
 * live-reads.test.ts -- what a callback reads of a live read (`readHeld`): the host's answer, a copy kept from an earlier launch read as though it were not there, since a callback reads once and keeps it, as a file tree's search indexes every path.
 */

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskTreeAnswer } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { NO_REPOSITORY } from "@repo/host/app-state";
import { afterEach, test, vi } from "vitest";
import { readHeld, repositoryPathsQuery } from "./live-reads.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { testQueryClientNow, writeAppState } from "./testing/copy-feedback.js";

const TASK_ID = "task-invites";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

/** A listing of the repository's every path, as the host answers one. */
function listing(...names: string[]): TaskTreeAnswer {
  return {
    folder: {
      path: "",
      repository: "acme/relay",
      branch: "main",
      entries: names.map((name) => ({ name, kind: "file" as const })),
      truncated: false,
    },
  };
}

/** The document with the task's paths standing as `held`. */
function withPaths(held: {
  readonly rows: TaskTreeAnswer;
  readonly kept?: true;
  readonly failed?: true;
}) {
  return { ...document, [LIVE_READ.REPOSITORY_PATHS]: { [TASK_ID]: { [NO_REPOSITORY]: held } } };
}

afterEach(() => {
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

test("a callback's read of paths kept from an earlier launch answers the host's listing once it lands, with a file a teammate added since", async () => {
  fakeActPort({});
  writeAppState(withPaths({ rows: listing("README.md"), kept: true }));

  let read: TaskTreeAnswer | undefined;

  const reading = readHeld(testQueryClientNow(), repositoryPathsQuery({ taskId: TASK_ID })).then(
    (answer) => {
      read = answer;
    },
  );

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  const beforeAnswer = read;
  writeAppState(withPaths({ rows: listing("README.md", "src/seats.ts") }));
  await reading;

  assert.equal(beforeAnswer, undefined, "the kept listing alone answers nothing");
  assert.deepEqual(read, listing("README.md", "src/seats.ts"));
});

test("a callback's read of a kept path list whose last read failed asks it again and answers the new listing, rather than the failure a launch left", async () => {
  fakeActPort({
    [ACT_KIND.TASKS_PATHS_RETRY]: () => {
      writeAppState(withPaths({ rows: listing("README.md", "src/seats.ts") }));

      return Promise.resolve();
    },
  });
  writeAppState(withPaths({ rows: listing("README.md"), kept: true, failed: true }));

  const read = await readHeld(testQueryClientNow(), repositoryPathsQuery({ taskId: TASK_ID }));

  assert.deepEqual(read, listing("README.md", "src/seats.ts"));
});
