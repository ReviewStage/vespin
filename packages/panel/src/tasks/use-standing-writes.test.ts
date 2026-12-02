// @vitest-environment jsdom

import assert from "node:assert/strict";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { SETTLED_STATUS, type TaskNames } from "@repo/features/tasks-model";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { Option, Schema } from "effect";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { KEPT, type Kept } from "../act.js";
import { type FakeActPort, fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { type WrittenTasksView, writeListedTasks } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { newestToastAction } from "../testing/toast.js";
import { ToastHost } from "../toast.js";
import {
  STANDING_SETTLED_IN_QUESTION,
  type StandingWrites,
  useStandingWrites,
} from "./use-standing-writes.js";

/** The one task the tab draws, at Todo. */
const NOTES = {
  id: "notes",
  workspaceId: "workspace-personal",
  name: "notes",
  createdAt: 4,
  updatedAt: 4,
  repository: null,
  status: TASK_STATUS.TODO,
};

/** The tasks the tab draws: `NOTES` alone. */
const VIEW: WrittenTasksView = { ...IDLE_TASKS_VIEW, listStatus: TASKS_READ.READY, tasks: [NOTES] };

/** A status write's payload, read back as the act's own schema admits it. */
const readStanding = Schema.decodeUnknownOption(
  Schema.Struct({ taskId: Schema.String, status: Schema.optionalKey(Schema.String) }),
);

/** No name being typed. */
const NO_NAMES_TYPED: TaskNames = new Map();

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

/** `VIEW` with an agent of `NOTES` running. */
const WORKING_VIEW: WrittenTasksView = {
  ...VIEW,
  tasks: [{ ...NOTES, agents: { total: 1, working: 1, pullRequestTotal: 0 } }],
};

/** Lets every promise settled so far run its continuations. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

type MountWritesResult = {
  writes: () => StandingWrites;
  payloads: unknown[];
};

/** The standing writes over `view`, drawn with their question under the window's toasts once the window's first read of it has landed, the act port answering `standing` and writing down each payload. */
async function mountWrites(
  standing: FakeActPort[typeof ACT_KIND.TASKS_SET_STANDING],
  view: WrittenTasksView = VIEW,
): Promise<MountWritesResult> {
  const payloads: unknown[] = [];
  fakeAppBridge({ onAppState: () => () => undefined });
  writeListedTasks(view);
  fakeActPort({
    [ACT_KIND.TASKS_SET_STANDING]: (payload, ...rest) => {
      payloads.push(payload);

      return standing(payload, ...rest);
    },
  });
  let writes: StandingWrites | undefined;

  const Probe = () => {
    writes = useStandingWrites(() => NO_NAMES_TYPED);

    return writes.dialog;
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(Fragment, null, createElement(Probe), createElement(ToastHost)),
      ),
    ),
  );

  await settle();

  return { writes: () => writes ?? assert.fail("the writes are drawn"), payloads };
}

test("a member assigned from a chip goes to main with the name the reader knows them by, and a refusal answers so", async () => {
  const { writes, payloads } = await mountWrites(() => Promise.resolve(false));
  let kept: Promise<Kept> = Promise.resolve(KEPT);

  await act(async () => {
    kept = writes().onSetTaskStanding(
      NOTES.id,
      { priority: TASK_PRIORITY.URGENT, assigneeId: "user-charles" },
      { assigneeName: "Charles" },
    );
  });

  assert.deepEqual(payloads, [
    {
      taskId: NOTES.id,
      priority: TASK_PRIORITY.URGENT,
      assigneeId: "user-charles",
      assigneeName: "Charles",
    },
  ]);
  assert.equal((await kept).kept, false);
});

test("Mark done's Undo leaves a status chosen since alone, though that choice is still unanswered", async () => {
  let answered = 0;

  // The Mark done is kept, and the status chosen after it waits on the service.
  const { writes, payloads } = await mountWrites(() => {
    answered += 1;

    return answered === 1 ? Promise.resolve(true) : new Promise(() => undefined);
  });

  act(() => writes().onSettleTasks([NOTES.id], SETTLED_STATUS.DONE));
  await settle();
  void writes().onSetTaskStanding(NOTES.id, { status: TASK_STATUS.IN_PROGRESS });
  const undo = newestToastAction();
  assert.ok(undo, "no Undo on the toast");
  assert.equal(undo.textContent, "Undo");
  act(() => undo.click());
  await settle();

  const written = payloads.map((payload) => Option.getOrUndefined(readStanding(payload))?.status);
  assert.deepEqual(written, [TASK_STATUS.DONE, TASK_STATUS.IN_PROGRESS]);
});

test("Mark done on a task whose agent runs sends nothing until confirmed, then asks the service to stop its agents", async () => {
  const { writes, payloads } = await mountWrites(() => Promise.resolve(true), WORKING_VIEW);

  act(() => writes().onSettleTasks([NOTES.id], SETTLED_STATUS.DONE));
  await settle();

  const dialog =
    document.querySelector<HTMLElement>('[role="alertdialog"]') ?? assert.fail("it asks first");

  assert.match(dialog.textContent ?? "", /Mark as Done\?/u);
  assert.deepEqual(payloads, [], "nothing is sent before the answer");

  const stop = [...dialog.querySelectorAll("button")].find(
    (button) => button.textContent === "Stop agent",
  );

  act(() => (stop ?? assert.fail("the act is offered")).click());
  await settle();
  assert.deepEqual(payloads, [{ taskId: NOTES.id, status: TASK_STATUS.DONE, stopAgents: true }]);
});

/** `VIEW` with `NOTES` under a Manager the list does not offer, as one archived since. */
const ARCHIVED_MANAGER_VIEW: WrittenTasksView = {
  ...VIEW,
  tasks: [
    {
      ...NOTES,
      manager: {
        agentId: "00000000-0000-4000-8000-00000000aaaa",
        name: "Rollout",
        face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL },
      },
    },
  ],
};

/** The question standing. */
function standingQuestion(): HTMLElement {
  return (
    document.querySelector<HTMLElement>('[role="alertdialog"]') ?? assert.fail("it asks first")
  );
}

/** The standing question's button named `label`. */
function questionButton(label: string): HTMLButtonElement {
  const button = [...standingQuestion().querySelectorAll("button")].find(
    (each) => each.textContent === label,
  );

  return button ?? assert.fail(`${label} is offered`);
}

test("taking a task off a Manager no longer offered asks first: withdrawn, it sends nothing and answers so; confirmed, it sends the change and answers kept", async () => {
  const { writes, payloads } = await mountWrites(
    () => Promise.resolve(true),
    ARCHIVED_MANAGER_VIEW,
  );

  let answered: Kept | undefined;

  act(() => {
    void writes()
      .onSetTaskStanding(NOTES.id, { managerAgentId: null })
      .then((kept) => (answered = kept));
  });
  await settle();
  assert.match(standingQuestion().textContent ?? "", /Rollout is archived/u);
  act(() => questionButton("Cancel").click());
  await settle();
  assert.deepEqual(answered, { kept: false, cause: STANDING_SETTLED_IN_QUESTION });
  assert.deepEqual(payloads, [], "nothing is sent for a question withdrawn");

  act(() => {
    void writes()
      .onSetTaskStanding(NOTES.id, { managerAgentId: null })
      .then((kept) => (answered = kept));
  });
  await settle();
  act(() => questionButton("Change Manager").click());
  await settle();
  assert.deepEqual(payloads, [{ taskId: NOTES.id, managerAgentId: null }]);
  assert.deepEqual(answered, KEPT);
});

test("a change off a Manager no longer offered that the service refuses says so in its question and answers at once, so what moved with it is put back whatever the question does next", async () => {
  const { writes } = await mountWrites(() => Promise.resolve(false), ARCHIVED_MANAGER_VIEW);
  let answered: Kept | undefined;

  act(() => {
    void writes()
      .onSetTaskStanding(NOTES.id, { managerAgentId: null })
      .then((kept) => (answered = kept));
  });
  await settle();
  act(() => questionButton("Change Manager").click());
  await settle();
  assert.match(standingQuestion().textContent ?? "", /The Manager could not be changed/u);
  assert.deepEqual(answered, { kept: false, cause: STANDING_SETTLED_IN_QUESTION });
});
