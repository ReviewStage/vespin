// @vitest-environment jsdom

/**
 * folder-follow.test.ts -- a file tree's folder under Instant surfaces: the listing kept from an earlier launch answers at once, and the host's answer that replaces it is told to the tree.
 */

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskTreeAnswer } from "@repo/features/task-wire";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { NO_REPOSITORY } from "@repo/host/app-state";
import { afterEach, test, vi } from "vitest";
import type { FolderListing } from "../file-tree/contract.js";
import { repositoryFolderQuery } from "../live-reads.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { testQueryClientNow, writeAppState } from "../testing/copy-feedback.js";
import { followFolders } from "./folder-follow.js";

const TASK_ID = "task-invites";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

/** The root folder listed, as the host answers it. */
function rootListing(...names: string[]): TaskTreeAnswer {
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

/** The document with the task's root folder standing as `held`. */
function withRoot(held: { readonly rows: TaskTreeAnswer; readonly kept?: true }) {
  return {
    ...document,
    [LIVE_READ.REPOSITORY_FOLDER]: { [TASK_ID]: { [NO_REPOSITORY]: { "": held } } },
  };
}

afterEach(() => {
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

test("a folder kept from an earlier launch lists at once, and the host's answer with a file a teammate added is told after it", async () => {
  fakeActPort({});
  writeAppState(withRoot({ rows: rootListing("README.md"), kept: true }));
  const told: { readonly path: string; readonly listing: FolderListing }[] = [];

  const follow = followFolders(
    testQueryClientNow(),
    (path) => repositoryFolderQuery({ taskId: TASK_ID }, path),
    { failure: TASK_CALL_FAILURE.UNANSWERED },
    (path, listing) => told.push({ path, listing }),
  );

  const first = await follow.read("");
  writeAppState(withRoot({ rows: rootListing("README.md", "seats.ts") }));
  follow.release();

  assert.deepEqual(first, { entries: [{ name: "README.md", folder: false }], truncated: false });
  assert.deepEqual(told, [
    {
      path: "",
      listing: {
        entries: [
          { name: "README.md", folder: false },
          { name: "seats.ts", folder: false },
        ],
        truncated: false,
      },
    },
  ]);
});
