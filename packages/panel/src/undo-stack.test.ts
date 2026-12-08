// @vitest-environment jsdom
import assert from "node:assert/strict";
import type { AgentInboxReadStateParams } from "@repo/features/agent-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskSummary } from "@repo/features/task-wire";
import type { TasksPinParams } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { createElement } from "react";
import { afterEach, test, vi } from "vitest";
import { listedTaskRows } from "./testing/history-rows.js";
import {
  forgetUndo,
  pressRows,
  pressTakeBack,
  pressWrite,
  ROW_WRITE,
  type RowDoors,
  type RowWrite,
  type TakeBackWrite,
  type TaskRows,
  UNDO_RAN,
  type UndoWrite,
  undoLast,
} from "./undo-stack.js";

const TASK_ID = "3f2c8a51-6d0e-4b7a-9c14-2e5f7a9b0d36";

afterEach(forgetUndo);

function tasksShowing(pinned: boolean): readonly TaskSummary[] {
  const task: TaskSummary = {
    id: TASK_ID,
    workspaceId: "workspace-personal",
    name: "Teammate invitations",
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    ...(pinned ? { pinnedAt: 3 } : undefined),
  };

  return [task];
}

interface PinWindow {
  readonly doors: RowDoors<TaskRows, typeof ACT_KIND.TASKS_PIN>;
  readonly sent: TasksPinParams[];
  readonly show: (pinned: boolean) => void;
}

function standWindow(): PinWindow {
  let drawn = tasksShowing(false);
  const sent: TasksPinParams[] = [];

  const show = (pinned: boolean) => {
    drawn = tasksShowing(pinned);
  };

  const send = (payload: TasksPinParams) => {
    sent.push(payload);
    show(payload.pinned);

    return Promise.resolve(true);
  };

  return { doors: { rows: () => listedTaskRows(drawn), send }, sent, show };
}

async function pin(window: PinWindow): Promise<void> {
  const pressed = pressRows(ROW_WRITE.TASK_PIN, window.doors, [
    { id: TASK_ID, after: { pinned: true, position: null } },
  ]);

  assert.equal(await window.doors.send({ taskId: TASK_ID, pinned: true }), true);
  pressed.keep("Task pinned");
}

test("⌘Z leaves a pin taken back since, on another Mac, as it stands, and sends nothing", async () => {
  const window = standWindow();
  await pin(window);
  window.show(false);

  const undone = await undoLast();

  assert.equal(undone, UNDO_RAN.CHANGED);
  assert.deepEqual(window.sent, [{ taskId: TASK_ID, pinned: true }]);
});

const PIN_WRITE = {
  words: "Task pinned",
  unmasked: () => true,
  kind: ACT_KIND.TASKS_PIN,
  read: (_rows, taskId) => taskId,
  act: (send, taskId) => send({ taskId, pinned: true }),
  undo: (send, taskId) => send({ taskId, pinned: false }),
  holds: (rows, taskId) => rows.listed(taskId)?.pinnedAt !== undefined,
  undone: (rows, taskId) => {
    const task = rows.listed(taskId);

    return task !== undefined && task.pinnedAt === undefined;
  },
  refused: (kept) => (kept ? undefined : "The task could not be pinned."),
  surface: FAILURE_SURFACE.TASK_MARK,
} satisfies UndoWrite<TaskRows, string, string, typeof ACT_KIND.TASKS_PIN, boolean>;

test("⌘Z leaves a declared write's target changed since as it stands, and sends nothing", async () => {
  const window = standWindow();
  assert.equal(await pressWrite(PIN_WRITE, window.doors, TASK_ID), true);
  window.show(false);

  const undone = await undoLast();

  assert.equal(undone, UNDO_RAN.CHANGED);
  assert.deepEqual(window.sent, [{ taskId: TASK_ID, pinned: true }]);
});

function takeBackWrite(
  sent: string[],
  undoing: Promise<void> = Promise.resolve(),
): TakeBackWrite<undefined, string, number, number> {
  return {
    words: (itemId) => `Resolved ${itemId}`,
    glyph: () => createElement("span"),
    unmasked: () => true,
    act: (_doors, itemId) => Promise.resolve(sent.push(`act ${itemId}`)),
    undo: (_doors, itemId) => {
      const at = sent.push(`undo ${itemId}`);

      return undoing.then(() => at);
    },
    refused: () => undefined,
    unheld: () => undefined,
  };
}

test("once the account changes, an undo queued behind another sends nothing, and a write still out keeps no entry", async () => {
  const sent: string[] = [];
  let open = () => {};

  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });

  const window = standWindow();
  await pressTakeBack(takeBackWrite(sent, gate), undefined, "item-1");
  await pressTakeBack(takeBackWrite(sent, gate), undefined, "item-2");
  const first = undoLast();
  const queued = undoLast();
  await vi.waitFor(() => assert.ok(sent.includes("undo item-2")));

  const pinning = pressWrite(
    { ...PIN_WRITE, act: (send, taskId) => gate.then(() => send({ taskId, pinned: true })) },
    window.doors,
    TASK_ID,
  );

  const pressed = pressRows(ROW_WRITE.TASK_PIN, window.doors, [
    { id: TASK_ID, after: { pinned: true, position: null } },
  ]);

  forgetUndo();
  open();
  await Promise.all([first, queued, pinning]);
  const said = pressed.keep("Task pinned");
  const after = await undoLast();

  assert.deepEqual(sent, ["act item-1", "act item-2", "undo item-2"]);
  assert.equal(said, undefined);
  assert.equal(after, undefined);
  assert.deepEqual(window.sent, [{ taskId: TASK_ID, pinned: true }]);
});

test("⌘Z on a row no longer drawn reads it where it is kept and sends the undo while the row still holds what was pressed", async () => {
  const ITEM_ID = "8c1d2e3f-4a5b-4c6d-9e7f-0a1b2c3d4e5f";
  let drawn = new Map([[ITEM_ID, true]]);
  const kept = new Map([[ITEM_ID, false]]);
  const sent: AgentInboxReadStateParams[] = [];

  const MARK = {
    read: (rows, itemId) => {
      const unread = rows.get(itemId);

      return unread === undefined ? undefined : { unread };
    },
    readNow: (itemId) => {
      const unread = kept.get(itemId);

      return Promise.resolve(unread === undefined ? undefined : { unread });
    },
    holds: (now, wanted) => now.unread === wanted.unread,
    kind: ACT_KIND.AGENTS_INBOX_READ_STATE,
    send: (send, itemId, { unread }) => send({ itemId, unread }).then(() => ({ kept: true })),
    unmasked: true,
    surface: FAILURE_SURFACE.INBOX_MARK,
  } satisfies RowWrite<
    ReadonlyMap<string, boolean>,
    { readonly unread: boolean },
    typeof ACT_KIND.AGENTS_INBOX_READ_STATE
  >;

  const doors: RowDoors<ReadonlyMap<string, boolean>, typeof ACT_KIND.AGENTS_INBOX_READ_STATE> = {
    rows: () => drawn,
    send: (payload) => {
      sent.push(payload);

      return Promise.resolve({ id: payload.itemId, unread: payload.unread });
    },
  };

  pressRows(MARK, doors, [{ id: ITEM_ID, after: { unread: false } }]).keep("Marked read");
  drawn = new Map();

  const undone = await undoLast();

  assert.deepEqual(
    { undone, sent },
    { undone: UNDO_RAN.APPLIED, sent: [{ itemId: ITEM_ID, unread: true }] },
  );
});
