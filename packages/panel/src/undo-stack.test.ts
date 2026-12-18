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

test("a write refused after its Undo was pressed still answers that it was refused", async () => {
  let answer = (_refused: number) => {};

  const answering = new Promise<number>((resolve) => {
    answer = resolve;
  });

  const write: TakeBackWrite<undefined, string, number, number> = {
    ...takeBackWrite([]),
    act: () => answering,
    refused: (_itemId, refused) =>
      refused === 0
        ? undefined
        : {
            whole: true,
            words: "Not resolved.",
            failure: { surface: FAILURE_SURFACE.INBOX_CLOSE, cause: "Not resolved." },
          },
  };

  const pressed = pressTakeBack(write, undefined, "item-1");
  const undoing = undoLast();
  answer(1);

  assert.equal(await pressed, true);
  await undoing;
});

const ITEM_ID = "8c1d2e3f-4a5b-4c6d-9e7f-0a1b2c3d4e5f";
const OTHER_ITEM_ID = "9d2e3f4a-5b6c-4d7e-8f9a-1b2c3d4e5f6a";

type Marks = ReadonlyMap<string, boolean>;

function marking(readNow: (itemId: string) => Promise<boolean | undefined>) {
  const sent: AgentInboxReadStateParams[] = [];
  let drawn: Marks = new Map();

  const write = {
    read: (rows, itemId) => {
      const unread = rows.get(itemId);

      return unread === undefined ? undefined : { unread };
    },
    readNow: (itemId) =>
      readNow(itemId).then((unread) => (unread === undefined ? undefined : { unread })),
    holds: (now, wanted) => now.unread === wanted.unread,
    kind: ACT_KIND.AGENTS_INBOX_READ_STATE,
    send: (send, itemId, { unread }) => send({ itemId, unread }).then(() => ({ kept: true })),
    unmasked: true,
    surface: FAILURE_SURFACE.INBOX_MARK,
  } satisfies RowWrite<
    Marks,
    { readonly unread: boolean },
    typeof ACT_KIND.AGENTS_INBOX_READ_STATE
  >;

  const doors: RowDoors<Marks, typeof ACT_KIND.AGENTS_INBOX_READ_STATE> = {
    rows: () => drawn,
    send: (payload) => {
      sent.push(payload);

      return Promise.resolve({ id: payload.itemId, unread: payload.unread });
    },
  };

  return {
    sent,
    draw: (rows: Marks) => {
      drawn = rows;
    },
    markedRead: (itemIds: readonly string[]) =>
      pressRows(
        write,
        doors,
        itemIds.map((id) => ({ id, after: { unread: false } })),
      ).keep("Marked read"),
  };
}

test("⌘Z on a row no longer drawn reads it where it is kept and sends the undo while the row still holds what was pressed", async () => {
  const marks = marking((itemId) => Promise.resolve(itemId === ITEM_ID ? false : undefined));
  marks.draw(new Map([[ITEM_ID, true]]));
  marks.markedRead([ITEM_ID]);
  marks.draw(new Map());

  const undone = await undoLast();

  assert.deepEqual(
    { undone, sent: marks.sent },
    { undone: UNDO_RAN.APPLIED, sent: [{ itemId: ITEM_ID, unread: true }] },
  );
});

test("⌘Z over rows, one read where it is kept, checks a drawn row as it stands once that read answers, so a change made meanwhile stands", async () => {
  const { promise: keptRead, resolve: answerKept } = Promise.withResolvers<boolean>();
  const marks = marking(() => keptRead);
  marks.draw(
    new Map([
      [ITEM_ID, true],
      [OTHER_ITEM_ID, true],
    ]),
  );
  marks.markedRead([ITEM_ID, OTHER_ITEM_ID]);
  marks.draw(new Map([[ITEM_ID, false]]));

  const undone = undoLast();
  await Promise.resolve();
  marks.draw(new Map([[ITEM_ID, true]]));
  answerKept(false);

  assert.deepEqual(
    { undone: await undone, sent: marks.sent },
    { undone: UNDO_RAN.APPLIED, sent: [{ itemId: OTHER_ITEM_ID, unread: true }] },
  );
});

test("⌘Z whose read where the row is kept answers after the account changed sends nothing", async () => {
  const { promise: keptRead, resolve: answerKept } = Promise.withResolvers<boolean>();
  const marks = marking(() => keptRead);
  marks.draw(new Map([[ITEM_ID, true]]));
  marks.markedRead([ITEM_ID]);
  marks.draw(new Map());

  const undone = undoLast();
  await Promise.resolve();
  forgetUndo();
  answerKept(false);
  await undone;

  assert.deepEqual(marks.sent, []);
});
