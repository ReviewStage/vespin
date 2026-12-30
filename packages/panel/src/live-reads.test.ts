// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import type { Task, TaskTreeAnswer } from "@repo/features/task-wire";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { NO_REPOSITORY } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { usePoolRows } from "@repo/host/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import {
  descriptionCommentsQuery,
  heldTaskQuery,
  poolRowsQuery,
  readHeld,
  repositoryPathsQuery,
  useHeld,
  useLiveRead,
  workspaceMembersQuery,
} from "./live-reads.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "./testing/copy-feedback.js";

const TASK_ID = "task-invites";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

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

function withPaths(held: {
  readonly rows: TaskTreeAnswer;
  readonly kept?: true;
  readonly failed?: true;
}) {
  return { ...document, [LIVE_READ.REPOSITORY_PATHS]: { [TASK_ID]: { [NO_REPOSITORY]: held } } };
}

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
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

function described(id: string, name: string, body: string): Task {
  return {
    id,
    workspaceId: "workspace-personal",
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    description: { body, assumptions: [] },
  };
}

const INVITES = described(TASK_ID, "Invite links", "Send the invites.");

const SEATS = described("task-seats", "Seat count", "Count the seats.");

function withHeld(...tasks: readonly Task[]) {
  return {
    ...document,
    [LIVE_READ.HELD_TASK]: Object.fromEntries(tasks.map((task) => [task.id, { rows: { task } }])),
  };
}

type HeldTaskRows = ReturnType<typeof heldValue<{ readonly task: Task }>>;

function HeldTask({ taskId, drawn }: { taskId: string; drawn: HeldTaskRows[] }): null {
  const rows = heldValue(useHeld(heldTaskQuery(taskId)));

  if (rows !== undefined && "task" in rows) drawn.push(rows);

  return null;
}

function drawHeld(taskId: string, drawn: HeldTaskRows[]): void {
  act(() => root?.render(withQueryClient(createElement(HeldTask, { taskId, drawn }))));
}

test("a task read again after another was opened hands back the rows it drew before, when the host lays them anew unchanged", () => {
  fakeActPort({});
  root = createRoot(window.document.createElement("div"));
  const drawn: HeldTaskRows[] = [];
  writeAppState(withHeld(INVITES));
  drawHeld(INVITES.id, drawn);
  const first = drawn.at(-1);

  act(() => writeAppState(withHeld(SEATS)));
  drawHeld(SEATS.id, drawn);
  act(() => writeAppState(withHeld({ ...INVITES, description: { ...INVITES.description } })));
  drawHeld(INVITES.id, drawn);

  assert.notEqual(first, undefined);
  assert.equal(drawn.at(-1), first);
});

function MembersRetry({
  workspaceId,
  enabled = workspaceId !== undefined,
}: {
  workspaceId: string | undefined;
  enabled?: boolean;
}) {
  const { retry } = useLiveRead({ ...workspaceMembersQuery(workspaceId), enabled });

  return createElement("button", { type: "button", onClick: retry });
}

test("a live read's retry reads again what the component shows, following its key, disabled or not, and resting while it has none", async () => {
  const retried: unknown[] = [];
  const followed: unknown[] = [];
  fakeActPort({
    [ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]: (key) => {
      followed.push(key);

      return new Promise<never>(() => undefined);
    },
    [ACT_KIND.WORKSPACE_MEMBERS_RETRY]: (key) => {
      retried.push(key);

      return Promise.resolve();
    },
  });
  writeAppState(document);
  const place = window.document.createElement("div");
  root = createRoot(place);

  const pressFor = async (workspaceId: string | undefined, enabled?: boolean) => {
    act(() =>
      root?.render(
        withQueryClient(
          createElement(MembersRetry, { workspaceId, ...(enabled !== undefined && { enabled }) }),
        ),
      ),
    );
    await act(async () => place.querySelector("button")?.click());
  };

  await pressFor("workspace-relay");
  await pressFor("workspace-personal");
  await pressFor(undefined);
  await pressFor("workspace-resting", false);

  expect(retried).toEqual([
    { workspaceId: "workspace-relay" },
    { workspaceId: "workspace-personal" },
    { workspaceId: "workspace-resting" },
  ]);
  expect(followed).toEqual([
    { workspaceId: "workspace-relay" },
    { workspaceId: "workspace-personal" },
  ]);
});

test("a read drawn through the panel's query and the host's own opens one follow", async () => {
  const followed: unknown[] = [];
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: (key) => {
      followed.push(key);

      return new Promise<never>(() => undefined);
    },
  });
  writeAppState(document);

  function Reader(): null {
    useHeld(poolRowsQuery(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana"));
    usePoolRows(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana");

    return null;
  }

  root = createRoot(window.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(Reader))));

  expect(followed).toEqual([
    { kind: POOL_KIND.INBOX_THREAD, index: POOL_INDEX.WHOLE, value: "user-dana" },
  ]);
});

test("a reader that turns to comments already in the cache follows them by their own subject", async () => {
  const followed: unknown[] = [];
  fakeActPort({
    [ACT_KIND.TASKS_COMMENTS_FOLLOW]: (key) => {
      followed.push(key);

      return new Promise<never>(() => undefined);
    },
  });
  writeAppState({
    ...document,
    [LIVE_READ.DESCRIPTION_COMMENTS]: {
      [COMMENT_SUBJECT.DESCRIPTION]: {},
      [COMMENT_SUBJECT.PAGE]: {},
      [COMMENT_SUBJECT.MEDIA]: { "media-1": { rows: [] }, "media-2": { rows: [] } },
    },
  });

  function Comments({ mediaId }: { mediaId: string }): null {
    useHeld(descriptionCommentsQuery({ mediaId }));

    return null;
  }

  root = createRoot(window.document.createElement("div"));

  for (const mediaId of ["media-1", "media-2"]) {
    await act(async () => root?.render(withQueryClient(createElement(Comments, { mediaId }))));
  }

  expect(followed).toEqual([{ mediaId: "media-1" }, { mediaId: "media-2" }]);
});
