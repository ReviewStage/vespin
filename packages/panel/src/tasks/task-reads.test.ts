// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import type { Task } from "@repo/features/task-wire";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { descriptionCommentsQuery, heldTaskQuery, useRead } from "@repo/host/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { liveStreams } from "../testing/live-streams.js";
import { useHistoryRows } from "./use-history-rows.js";

const TASK_ID = "task-invites";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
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
  const rows = heldValue(useRead(heldTaskQuery(taskId)));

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
    useRead(descriptionCommentsQuery({ mediaId }));

    return null;
  }

  root = createRoot(window.document.createElement("div"));

  for (const mediaId of ["media-1", "media-2"]) {
    await act(async () => root?.render(withQueryClient(createElement(Comments, { mediaId }))));
  }

  expect(followed).toEqual([{ mediaId: "media-1" }, { mediaId: "media-2" }]);
});

test("a task's history draws what the host streams, and says a failed read until rows land", async () => {
  const { open, follow } = liveStreams<typeof ACT_KIND.TASKS_HISTORY_FOLLOW>();
  fakeActPort({
    [ACT_KIND.TASKS_HISTORY_FOLLOW]: () => Promise.resolve(follow()),
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => new Promise<never>(() => undefined),
  });
  writeAppState(document);
  let now: ReturnType<typeof useHistoryRows> | undefined;

  function History(): null {
    now = useHistoryRows(TASK_ID);

    return null;
  }

  root = createRoot(window.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(History))));
  await vi.waitFor(() => expect(open.size).toBe(1));
  expect(now).toMatchObject({ rows: undefined, failed: false });

  const tell = (read: { readonly failed: true } | { readonly rows: { readonly revisions: [] } }) =>
    act(async () => {
      for (const each of open) await each({ slice: LIVE_READ.HISTORY, read });
    });

  await tell({ failed: true });
  await vi.waitFor(() => expect(now?.failed).toBe(true));

  await tell({ rows: { revisions: [] } });
  await vi.waitFor(() => expect(now?.rows).toEqual({ revisions: [] }));
  expect(now).toMatchObject({ failed: false, local: true });
});
