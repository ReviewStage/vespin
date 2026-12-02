// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import type { DescriptionEditRequest } from "@repo/features/description-edit";
import { DESCRIPTION_ACTOR, type Task } from "@repo/features/task-wire";
import { TASK_CALL_FAILURE, type TasksEditAnswer } from "@repo/features/tasks-view";
import { NO_EXPERIMENTS } from "@repo/settings";
import {
  type DescriptionCommentsControl,
  DescriptionCommentsProvider,
} from "@repo/ui/description-comments";
import { DIAGRAM_DRAWING, type DiagramModule } from "@repo/ui/diagram-contract";
import { Effect } from "effect";
import { act, createElement, Fragment, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { SideBundles } from "../bundle-loader.js";
import type {
  DescriptionEditorModule,
  DescriptionEditorPlacement,
  DescriptionEditorProps,
  EditorHistory,
  PlacedWords,
} from "../description-editor/contract.js";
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
import { ToastHost } from "../toast.js";
import { DescriptionBody } from "./description-body.js";
import { descriptionEditMutation } from "./description-edit-mutation.js";
import { useDescriptionWordsUnsaved } from "./use-description-editing.js";

/**
 * The editor itself is TipTap in a bundle of its own (`../description-editor/`),
 * tested beside it. Here the document mounts a stand-in for that bundle at
 * its one boundary, the bundle's importer, and the tests speak as the
 * editor would: the text it hands over, its finish, and its leaving up.
 */

const BODY = DOCUMENT_TASK.description.body;

const CHARLES = { userId: "user-charles", name: "Charles Pan" };

/** Every editor the document mounted, newest last, with what it was handed, what it was asked to take, where a press on its room put its caret, and the history it left as it was taken down. */
const mounted: {
  props: DescriptionEditorProps;
  destroyed: boolean;
  took: [string, string][];
  placed: DescriptionEditorPlacement[];
  left: EditorHistory[];
}[] = [];

/** Where the line of the words the stand-in opened on stands in the window, as a laid-out editor answers; none, as when the words were not found, unless a test lays it out. */
let wordsLine: (() => number) | undefined;

/** The words the stand-in's caret stands in as it closes, as a laid-out editor answers; none unless a test lays them out. */
let caretOn: PlacedWords | undefined;

/** The words last typed into the stand-in through `type`, which the history it leaves ends on. */
let typed: string | undefined;

/** The stand-in for the editor's bundle: it records what it is handed and takes a merged answer whole. */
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
      // Note that the stand-in's history ends on the last words the test typed, as a TipTap editor's ends on its text.
      history: () => {
        const history = { markdown: typed ?? props.markdown, undoes: true, redoes: true };
        left.push(history);

        return history;
      },
      selectionBox: () => undefined,
      toggleMark: () => undefined,
      turnInto: () => undefined,
      setLink: () => undefined,
      focus: () => undefined,
      destroy: () => {
        editor.destroyed = true;
      },
    };
  },
  mountComposer: () => assert.fail("the description document mounts no message box"),
  messageClipboard: () => assert.fail("the description document copies no message"),
};

/** The diagram bundle's stand-in: a picture named by the code and the appearance it was asked to draw. */
const diagramPicture = (code: string, appearance: string) =>
  `data:image/svg+xml,${encodeURIComponent(`${appearance}:${code}`)}`;

const DIAGRAM_STAND_IN: DiagramModule = {
  draw: (code, appearance) =>
    Promise.resolve({ kind: DIAGRAM_DRAWING.DRAWN, url: diagramPicture(code, appearance) }),
};

let bundles: SideBundles;

// Landed before any document renders, as both are once a description has been shown in this window.
beforeAll(async () => {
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
  // A document arriving is drawn at once where motion is held still.
  holdMotion();
  const ignore = () => undefined;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: true, addEventListener: ignore, removeEventListener: ignore }),
  });
});

afterEach(async () => {
  await letGoOfWords();
  releaseMotion();
  wordsLine = undefined;
  caretOn = undefined;
  typed = undefined;
  vi.restoreAllMocks();

  for (const root of roots.splice(0)) act(() => root.unmount());
  // Note that the saves a description left as it went answer before the test's client is cleared.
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

/** What the window tells its shell of the descriptions' words, drawn beside the description as a shell would read it. */
function UnsavedWords(): ReactElement {
  return createElement("output", { "data-unsaved-words": String(useDescriptionWordsUnsaved()) });
}

/** Main's document handed again with a teammate signed in, as an account switch hands it. */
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

/** Whether the window says a description holds words not saved. */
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

  // Note that a description with no comments control draws none, as a template does.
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

  /** The description as a task's page draws it, saving through `edit` by the task's id. */
  const renderPage = (task: Task, edit: TaskEdit) =>
    draw(createElement(TaskPage, { task, edit, onRename }));

  render(first);

  const unmount = () => {
    act(() => root.unmount());
    roots.splice(roots.indexOf(root), 1);
  };

  return { container, sent, renamed, render, renderPage, unmount };
}

/** How a task's page saves a description's edit: by the task's id. */
type TaskEdit = (taskId: string, request: DescriptionEditRequest) => Promise<TasksEditAnswer>;

/** The description as a task's page draws it, its edits saved through `edit` with the open task's id. */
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

/** The editor open now, as the document handed it over. */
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
  assert.equal(newestToastSays(), "Your description edits could not be saved.Retry");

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

test("words a description was left with go once another account signs in, so neither Retry nor coming back saves them as it", async () => {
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

/** The description as a teammate's save left it: their text, saved after the one the page opened on, by them. */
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
    // The editor hands its words over once the typing pauses.
    act(() => vi.advanceTimersByTime(200));

    render(savedBy(`${BODY}Charles's.\n`, 3), door);
    await settle();
    assert.deepEqual(editor?.took, [], "nothing is laid over words not yet saved");

    // The words save a beat later, as a change from the text they were typed over, which the service lays over Charles's.
    act(() => vi.advanceTimersByTime(1_000));
    await settle();
    assert.deepEqual(sent, [{ description: { base: BODY, value: mine } }]);

    // The host draws the description the save answered, the developer's last, before the save's answer arrives.
    render(savedBy(merged, 4, { userId: "user-me", name: "Me" }), door);
    answer({ saved: true });
    await settle();
    assert.deepEqual(editor?.took, [[mine, merged]]);
  } finally {
    vi.useRealTimers();
  }
});
