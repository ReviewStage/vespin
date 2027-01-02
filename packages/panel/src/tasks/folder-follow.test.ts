// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskTreeAnswer } from "@repo/features/task-wire";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { NO_REPOSITORY } from "@repo/host/app-state";
import { repositoryFolderQuery, useLiveReadSource } from "@repo/host/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import type { FolderListing } from "../file-tree/contract.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { followFolders } from "./folder-follow.js";

const TASK_ID = "task-invites";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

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

function withRoot(held: { readonly rows: TaskTreeAnswer; readonly kept?: true }) {
  return {
    ...document,
    [LIVE_READ.REPOSITORY_FOLDER]: { [TASK_ID]: { [NO_REPOSITORY]: { "": held } } },
  };
}

let root: Root | undefined;

function drawSources(): ReturnType<typeof useLiveReadSource> {
  let sources: ReturnType<typeof useLiveReadSource> | undefined;

  function Reader(): null {
    sources = useLiveReadSource();

    return null;
  }

  root = createRoot(window.document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Reader))));
  assert.ok(sources !== undefined);

  return sources;
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

test("a folder whose kept listing a launch lays after the tree asked lists it, and the host's answer with a file a teammate added is told after it", async () => {
  fakeActPort({});
  writeAppState(document);
  const sourceOf = drawSources();
  const told: { readonly path: string; readonly listing: FolderListing }[] = [];

  const follow = followFolders(
    (path) => sourceOf(repositoryFolderQuery({ taskId: TASK_ID }, path)),
    { failure: TASK_CALL_FAILURE.UNANSWERED },
    (path, listing) => told.push({ path, listing }),
  );

  const reading = follow.read("");

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  act(() => writeAppState(withRoot({ rows: rootListing("README.md"), kept: true })));
  const first = await reading;
  act(() => writeAppState(withRoot({ rows: rootListing("README.md", "seats.ts") })));
  follow.release();

  assert.deepEqual(first, { entries: [{ name: "README.md", folder: false }], truncated: false });
  assert.deepEqual(told.at(-1), {
    path: "",
    listing: {
      entries: [
        { name: "README.md", folder: false },
        { name: "seats.ts", folder: false },
      ],
      truncated: false,
    },
  });
});
