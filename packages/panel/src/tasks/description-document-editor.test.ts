// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import type { DescriptionEditRequest } from "@repo/features/description-edit";
import { DESCRIPTION_ACTOR, type Task } from "@repo/features/task-wire";
import { TASK_CALL_FAILURE, type TasksEditAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { NO_EXPERIMENTS } from "@repo/settings";
import { DIAGRAM_DRAWING, type DiagramModule } from "@repo/ui/diagram-contract";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { Effect } from "effect";
import { act, createElement, Fragment, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { SideBundles } from "../bundle-loader.js";
import {
  type DescriptionEditorModule,
  type DescriptionEditorPlacement,
  type DescriptionEditorProps,
  type EditorHistory,
  FINISH,
  type PlacedWords,
} from "../description-editor/contract.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { stateWith, writeExperiments } from "../testing/app-state.js";
import {
  settledWrites,
  settleQueries,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { holdMotion, releaseMotion } from "../testing/motion-held.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { landedBundles, onSideBundles } from "../testing/side-bundles.js";
import { newestToastAction, newestToastSays } from "../testing/toast.js";
import { letGoOfWords, WordsOwner } from "../testing/words-owner.js";
import { ToastHost } from "../toast-host.js";
import { CommentFocusScope, useCommentFocus } from "./comment-focus.js";
import { DescriptionBody } from "./description-body.js";
import {
  type DescriptionCommentsControl,
  DescriptionCommentsProvider,
} from "./description-comments-control.js";
import { descriptionEditMutation } from "./description-edit-mutation.js";
import { useDescriptionWordsUnsaved } from "./use-description-editing.js";

const BODY = DOCUMENT_TASK.description.body;

const CHARLES = { userId: "user-charles", name: "Charles Pan" };

const mounted: {
  props: DescriptionEditorProps;
  destroyed: boolean;
  took: [string, string][];
  placed: DescriptionEditorPlacement[];
  left: EditorHistory[];
}[] = [];

let wordsLine: (() => number) | undefined;

let caretOn: PlacedWords | undefined;

let typed: string | undefined;

const STAND_IN: DescriptionEditorModule = {
  mount: (_host, props) => {
    const took: [string, string][] = [];
    const placed: DescriptionEditorPlacement[] = [];
    const left: EditorHistory[] = [];
    const editor = { props, destroyed: false, took, placed, left };
    mounted.push(editor);

    return {
      take: (sent, merged) => {
        editor.took.push([sent, merged]);

        return { base: merged, text: merged };
      },
      chooseMention: () => undefined,
      retypeMention: () => undefined,
      insertBlock: () => undefined,
      markdown: () => props.markdown,
      replaceAnchors: () => undefined,
      setAria: () => undefined,
      focusAt: (placement) => {
        placed.push(placement);
      },
      wordsTop: () => wordsLine?.(),
      caretWords: () => caretOn,
      insertPictures: () => undefined,
      settlePicture: () => undefined,
      removePicture: () => undefined,
      selectionSpan: () => undefined,
      blockSpan: () => undefined,
      history: () => {
        const history = { markdown: typed ?? props.markdown, undoes: true, redoes: true };
        left.push(history);

        return history;
      },
      selectionBox: () => undefined,
      toggleMark: () => undefined,
      toggleQuote: () => undefined,
      turnInto: () => undefined,
      setLink: () => undefined,
      focus: () => undefined,
      destroy: () => {
        editor.destroyed = true;
      },
    };
  },
  mountComposer: () => assert.fail("the description document mounts no message box"),
  mountPrompt: () => assert.fail("the description document mounts no prompt editor"),
};

const diagramPicture = (code: string, appearance: string) =>
  `data:image/svg+xml,${encodeURIComponent(`${appearance}:${code}`)}`;

const DIAGRAM_STAND_IN: DiagramModule = {
  draw: (code, appearance) =>
    Promise.resolve({ kind: DIAGRAM_DRAWING.DRAWN, url: diagramPicture(code, appearance) }),
};

let bundles: SideBundles;

beforeAll(async () => {
  await loadMarkdown();
  bundles = await Effect.runPromise(
    landedBundles({
      descriptionEditor: () => Promise.resolve(STAND_IN),
      diagram: () => Promise.resolve(DIAGRAM_STAND_IN),
    }),
  );
});

const roots: Root[] = [];

beforeEach(() => {
  installScrollIntoView();
  holdMotion();
  const ignore = () => undefined;
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: ignore,
    removeEventListener: ignore,
  }));
});

afterEach(async () => {
  await letGoOfWords();
  releaseMotion();
  wordsLine = undefined;
  caretOn = undefined;
  typed = undefined;
  vi.restoreAllMocks();

  for (const root of roots.splice(0)) act(() => root.unmount());
  await settledWrites();
  document.body.innerHTML = "";
  mounted.length = 0;
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

function commentsOver(threads: readonly DescriptionCommentThread[]): DescriptionCommentsControl {
  return {
    taskId: "plan-1",
    threads,
    read: true,
    failed: false,
    onRetry: () => undefined,
    notes: new Map(),
    start: async () => ({ note: "not in this test" }),
    act: async () => true,
  };
}

function UnsavedWords(): ReactElement {
  return createElement("output", { "data-unsaved-words": String(useDescriptionWordsUnsaved()) });
}

function signInTeammate(): void {
  writeAppState(
    stateWith(NO_EXPERIMENTS, {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: "user-teammate",
        email: "teammate@example.com",
        name: "Teammate",
        provider: "github",
      },
    }),
  );
}

function unsavedWords(container: HTMLElement): boolean {
  return (
    container.querySelector("[data-unsaved-words]")?.getAttribute("data-unsaved-words") === "true"
  );
}

function mount(
  answers: readonly TasksEditAnswer[] = [],
  first: Task = DOCUMENT_TASK,
  threads?: readonly DescriptionCommentThread[],
) {
  const sent: DescriptionEditRequest[] = [];
  const renamed: string[] = [];
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  writeExperiments(NO_EXPERIMENTS);
  const saved: TasksEditAnswer = { saved: true };

  const onEdit = (request: DescriptionEditRequest) => {
    sent.push(request);

    return Promise.resolve(answers[sent.length - 1] ?? saved);
  };

  const onRename = (name: string) => {
    renamed.push(name);

    return Promise.resolve(true);
  };

  const commented = (page: ReactElement) =>
    threads === undefined
      ? page
      : createElement(DescriptionCommentsProvider, { value: commentsOver(threads) }, page);

  const draw = (page: ReactElement) =>
    act(() =>
      root.render(
        withQueryClient(
          onSideBundles(
            bundles,
            createElement(
              Fragment,
              null,
              commented(page),
              createElement(ToastHost),
              createElement(UnsavedWords),
              createElement(WordsOwner),
            ),
          ),
        ),
      ),
    );

  const render = (task: Task, door: typeof onEdit = onEdit) =>
    draw(
      createElement(DescriptionBody, {
        task,
        edit: descriptionEditMutation(task.id, door),
        onRename,
      }),
    );

  const renderPage = (task: Task, edit: TaskEdit) =>
    draw(createElement(TaskPage, { task, edit, onRename }));

  render(first);

  const unmount = () => {
    act(() => root.unmount());
    roots.splice(roots.indexOf(root), 1);
  };

  return { container, sent, renamed, draw, render, renderPage, unmount };
}

type TaskEdit = (taskId: string, request: DescriptionEditRequest) => Promise<TasksEditAnswer>;

function TaskPage({
  task,
  edit,
  onRename,
}: {
  task: Task;
  edit: TaskEdit;
  onRename: (name: string) => Promise<boolean>;
}): ReactElement {
  return createElement(DescriptionBody, {
    task,
    edit: descriptionEditMutation(task.id, (request) => edit(task.id, request)),
    onRename,
  });
}

function block(container: HTMLElement, label: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`);
  assert.ok(found, `the ${label} block`);

  return found;
}

function open(): DescriptionEditorProps {
  const editor = mounted.filter((held) => !held.destroyed).at(-1);
  assert.ok(editor, "an open editor");

  return editor.props;
}

test("a press while a tick is out waits its turn, and both land, the second over the text the first saved", async () => {
  const body = "## Steps\n- [ ] One\n- [ ] ![Upload screenshot](shot.png)\n";

  const answers = [
    Promise.withResolvers<TasksEditAnswer>(),
    Promise.withResolvers<TasksEditAnswer>(),
  ];

  const sent: DescriptionEditRequest[] = [];

  const door = (request: DescriptionEditRequest): Promise<TasksEditAnswer> => {
    sent.push(request);

    return answers[sent.length - 1]?.promise ?? Promise.resolve({ saved: true });
  };

  const { container, render } = mount();
  render({ ...DOCUMENT_TASK, description: { body, assumptions: [] } }, door);
  await settle();
  const boxes = [...container.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  assert.deepEqual(
    boxes.map((box) => box.getAttribute("aria-label")),
    ["One", "Upload screenshot"],
  );

  const ticked = () => boxes.map((box) => box.getAttribute("aria-checked") === "true");
  act(() => {
    for (const box of boxes) box.click();
  });
  await vi.waitFor(() => expect(ticked()).toEqual([true, true]));
  assert.equal(sent.length, 1, "the second waits for the first, drawn as pressed meanwhile");
  answers[0]?.resolve({ saved: true });
  await vi.waitFor(() => expect(sent.length).toBe(2));
  answers[1]?.resolve({ saved: true });
  await settle();

  const first = body.replace("[ ] One", "[x] One");
  assert.deepEqual(
    sent.map((request) => request.description),
    [
      { base: body, value: first },
      { base: first, value: first.replace("[ ] ![Upload", "[x] ![Upload") },
    ],
  );
  await vi.waitFor(() => expect(ticked()).toEqual([true, true]));
  assert.equal(newestToastSays(), undefined, "nothing is said of ticks that saved");
});

test("a save the service has not answered says it waits once it has waited, and not before", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    let answer: (answered: TasksEditAnswer) => void = () => undefined;

    const door = () =>
      new Promise<TasksEditAnswer>((resolve) => {
        answer = resolve;
      });

    const { container, render } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    act(() => open().onDraft(`${BODY}Mine.\n`));
    act(() => vi.advanceTimersByTime(1_000));
    await settle();
    const says = () => container.textContent?.includes("Waiting to save") === true;
    const early = says();

    for (const _second of [1, 2, 3, 4, 5]) {
      act(() => vi.advanceTimersByTime(1_000));
      await settle();
    }

    const waited = says();
    answer({ saved: true });
    await settle();

    assert.equal(early, false, "a save just sent says nothing");
    assert.equal(waited, true);
    assert.equal(says(), false, "the words go once the save lands");
  } finally {
    vi.useRealTimers();
  }
});

function keptAndSettled(keeps = true) {
  const kept: DescriptionEditRequest[] = [];
  const settled: string[] = [];
  fakeActPort({
    [ACT_KIND.TASKS_DESCRIPTION_DRAFT_KEEP]: ({ edit }) => {
      kept.push(edit);

      return Promise.resolve(keeps);
    },
    [ACT_KIND.TASKS_DESCRIPTION_DRAFT_SETTLE]: ({ draft }) => {
      settled.push(draft);

      return Promise.resolve();
    },
  });

  return { kept, settled };
}

function heldDoor() {
  const sent: DescriptionEditRequest[] = [];
  const waiting: (() => void)[] = [];

  const door = (request: DescriptionEditRequest) => {
    sent.push(request);

    return new Promise<TasksEditAnswer>((answer) => waiting.push(() => answer({ saved: true })));
  };

  const answered = async () => {
    for (const answer of waiting.splice(0)) answer();
    await settle();
  };

  const allAnswered = async () => {
    while (waiting.length > 0) await answered();
  };

  return { sent, door, answered, allAnswered };
}

async function paused(): Promise<void> {
  for (const _second of [1, 2]) {
    act(() => vi.advanceTimersByTime(1_000));
    await settle();
  }
}

test("words typed while a save waits are kept on the device, then saved after it and set aside once they land", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    const { kept, settled } = keptAndSettled();
    const { sent, door, answered } = heldDoor();
    const { container, render } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    act(() => open().onDraft(`${BODY}Mine.\n`));
    await paused();
    act(() => open().onDraft(`${BODY}Mine.\nMore.\n`));
    await paused();

    assert.equal(sent.length, 1, "one save at a time");
    assert.deepEqual(kept, [
      { description: { base: `${BODY}Mine.\n`, value: `${BODY}Mine.\nMore.\n` } },
    ]);

    await answered();
    await paused();
    await answered();

    assert.deepEqual(sent.at(-1), {
      description: { base: `${BODY}Mine.\n`, value: `${BODY}Mine.\nMore.\n` },
    });
    assert.deepEqual(settled, [`${BODY}Mine.\nMore.\n`]);
  } finally {
    vi.useRealTimers();
  }
});

test("words typed while a save waits are kept on the device when the developer leaves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    const { kept } = keptAndSettled();
    const { door, allAnswered } = heldDoor();
    const { container, render, unmount } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    act(() => open().onDraft(`${BODY}Mine.\n`));
    await paused();
    act(() => open().onDraft(`${BODY}Mine.\nMore.\n`));
    unmount();
    await settle();

    assert.deepEqual(kept, [
      { description: { base: `${BODY}Mine.\n`, value: `${BODY}Mine.\nMore.\n` } },
    ]);
    await allAnswered();
  } finally {
    vi.useRealTimers();
  }
});

test("words typed while a save waits and typed away again are set aside before the save lands", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    const { settled } = keptAndSettled();
    const { door, allAnswered } = heldDoor();
    const { container, render } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    act(() => open().onDraft(`${BODY}Mine.\n`));
    await paused();
    act(() => open().onDraft(`${BODY}Mine.\nMore.\n`));
    await paused();
    act(() => open().onDraft(`${BODY}Mine.\n`));
    await paused();

    assert.deepEqual(settled, [`${BODY}Mine.\nMore.\n`]);
    await allAnswered();
  } finally {
    vi.useRealTimers();
  }
});

test("taking theirs over a save that waited sets aside the words kept while it waited", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    const { settled } = keptAndSettled();
    const answers: ((answer: TasksEditAnswer) => void)[] = [];
    const door = () => new Promise<TasksEditAnswer>((answer) => answers.push(answer));
    const { container, render } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    act(() => open().onDraft(`${BODY}Mine.\n`));
    await paused();
    act(() => open().onDraft(`${BODY}Mine.\nMore.\n`));
    await paused();

    for (const answer of answers.splice(0)) answer({ conflict: { current: `${BODY}Theirs.\n` } });
    await settle();
    act(() => open().onDraft(`${BODY}Mine.\nMore.\nAnd more.\n`));
    await settle();

    const take = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Use theirs",
    );

    act(() => take?.click());
    await settle();

    assert.deepEqual(settled, [`${BODY}Mine.\nMore.\n`]);
  } finally {
    vi.useRealTimers();
  }
});

test("words the device could not keep while a save waits are kept again on the next pass", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    const { kept } = keptAndSettled(false);
    const { door, allAnswered } = heldDoor();
    const { container, render } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    act(() => open().onDraft(`${BODY}Mine.\n`));
    await paused();
    act(() => open().onDraft(`${BODY}Mine.\nMore.\n`));
    await paused();
    act(() => open().onFinish(0, FINISH.ESCAPE));
    await settle();

    assert.equal(kept.length, 2);
    await allAnswered();
  } finally {
    vi.useRealTimers();
  }
});

test("one Escape in the description closes the comment card open beside it", () => {
  let active: string | undefined;

  function OpenCard(): null {
    active = useCommentFocus().active;

    return null;
  }

  const { container, draw } = mount();
  draw(
    createElement(CommentFocusScope, {
      reveal: { thread: "thread-1", ask: 1 },
      children: createElement(
        Fragment,
        null,
        createElement(OpenCard),
        createElement(DescriptionBody, {
          task: DOCUMENT_TASK,
          edit: descriptionEditMutation(DOCUMENT_TASK.id, () => Promise.resolve({ saved: true })),
          onRename: () => Promise.resolve(true),
        }),
      ),
    }),
  );
  act(() => block(container, "Goal").click());
  expect(active).toBe("thread-1");

  act(() => open().onFinish(0, FINISH.ESCAPE));
  expect(active).toBeUndefined();
});

test("words handed over and not yet saved are sent when the developer leaves the description", async () => {
  const { container, sent, unmount } = mount();
  act(() => block(container, "Goal").click());
  act(() => open().onDraft(`${BODY}Mine.\n`));

  unmount();
  await settle();

  assert.deepEqual(sent, [{ description: { base: BODY, value: `${BODY}Mine.\n` } }]);
});

test("words typed in one description are saved to that description when another opens", async () => {
  const { container, render } = mount();
  const doors: string[] = [];

  const door = (taskId: string) => () => {
    doors.push(taskId);

    return Promise.resolve<TasksEditAnswer>({ saved: true });
  };

  const other = { ...DOCUMENT_TASK, id: "0c4f2e9a-7d1b-4a3e-8f6c-2b9d5e1a7c40" };
  render(DOCUMENT_TASK, door(DOCUMENT_TASK.id));
  act(() => block(container, "Goal").click());
  act(() => open().onDraft(`${BODY}Mine.\n`));

  render(other, door(other.id));
  await settle();

  assert.deepEqual(doors, [DOCUMENT_TASK.id]);
  assert.equal(container.querySelector(".description-document-editor"), null);
});

test("words whose save is refused as the developer leaves the description are kept, said in a toast that stands, and open again when they come back", async () => {
  const { container, sent, render } = mount([{ failure: TASK_CALL_FAILURE.UNANSWERED }]);
  const other = { ...DOCUMENT_TASK, id: "0c4f2e9a-7d1b-4a3e-8f6c-2b9d5e1a7c40" };
  act(() => block(container, "Goal").click());
  act(() => open().onDraft(`${BODY}Mine.\n`));

  render(other);
  await settle();

  assert.equal(sent.length, 1, "the save went as the description was left");
  assert.equal(newestToastSays(), "Couldn't save your description edits.Try again");

  render(DOCUMENT_TASK);
  await settle();

  assert.equal(open().markdown, `${BODY}Mine.\n`, "the editor opens on the kept words");
  assert.ok(
    container.textContent?.includes(
      "Not saved: could not connect. Check your internet connection.",
    ),
  );
  assert.equal(newestToastSays(), undefined, "the toast goes once the words are back");
  assert.equal(sent.length, 1, "nothing saves them on its own");
});

test("words a description was left with go once another account signs in, so neither Try again nor coming back saves them as it", async () => {
  const { container, sent, render } = mount([{ failure: TASK_CALL_FAILURE.UNANSWERED }]);
  const other = { ...DOCUMENT_TASK, id: "0c4f2e9a-7d1b-4a3e-8f6c-2b9d5e1a7c40" };
  act(() => block(container, "Goal").click());
  act(() => open().onDraft(`${BODY}Mine.\n`));
  render(other);
  await settle();
  const retry = newestToastAction();

  signInTeammate();
  render(other);
  await settle();
  act(() => retry?.click());
  await settle();
  render(DOCUMENT_TASK);
  await settle();

  assert.equal(newestToastSays(), undefined, "the toast over them goes with them");
  assert.equal(sent.length, 1, "nothing saves them as the account now signed in");
  assert.equal(container.querySelector(".description-document-editor"), null);
  assert.equal(unsavedWords(container), false);
});

function savedBy(body: string, updatedAt: number, by = CHARLES): Task {
  return {
    ...DOCUMENT_TASK,
    updatedAt,
    description: { ...DOCUMENT_TASK.description, body },
    lastEdit: { actor: DESCRIPTION_ACTOR.DEVELOPER, by, at: updatedAt, duringCall: false },
  };
}

test("an open editor holding unsaved words keeps them as a teammate saves, saves them as a change from what it opened on, and takes the merged answer", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  try {
    const mine = `${BODY}Mine.\n`;
    const merged = `${BODY}Charles's.\n\nMine.\n`;
    const sent: DescriptionEditRequest[] = [];
    let answer: (answered: TasksEditAnswer) => void = () => undefined;

    const door = (request: DescriptionEditRequest) => {
      sent.push(request);

      return new Promise<TasksEditAnswer>((resolve) => {
        answer = resolve;
      });
    };

    const { container, render } = mount();
    render(DOCUMENT_TASK, door);
    act(() => block(container, "Goal").click());
    const [editor] = mounted;
    act(() => open().onDraft(mine));
    act(() => vi.advanceTimersByTime(200));

    render(savedBy(`${BODY}Charles's.\n`, 3), door);
    await settle();
    assert.deepEqual(editor?.took, [], "nothing is laid over words not yet saved");

    act(() => vi.advanceTimersByTime(1_000));
    await settle();
    assert.deepEqual(sent, [{ description: { base: BODY, value: mine } }]);

    render(savedBy(merged, 4, { userId: "user-me", name: "Me" }), door);
    answer({ saved: true });
    await settle();
    assert.deepEqual(editor?.took, [[mine, merged]]);
  } finally {
    vi.useRealTimers();
  }
});
