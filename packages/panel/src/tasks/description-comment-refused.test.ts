// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { DescriptionCommentActionRequest } from "@repo/features/description-comment-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { Task } from "@repo/features/task-wire";
import { NO_EXPERIMENTS } from "@repo/settings";
import {
  type DescriptionCommentsControl,
  DescriptionCommentsProvider,
} from "@repo/ui/description-comments";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test } from "vitest";
import { useDraftsOwner } from "../composer-drafts.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer } from "../testing/app-bridge.js";
import { writeExperiments } from "../testing/app-state.js";
import { attachmentChipName } from "../testing/attachment-chip.js";
import {
  composerEditor,
  composerWords,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  writeInComposer,
} from "../testing/composer.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { DescriptionBody } from "./description-body.js";
import { CommentFocusScope } from "./description-comments.js";

const THREAD_ID = "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11";

const THREAD: DescriptionCommentThread = {
  id: THREAD_ID,
  scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
  quote: "single-use link",
  anchor: { from: 0, to: 15 },
  section: "Goal",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [
    {
      id: "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0baaaa",
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      writer: {
        actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
        by: { userId: "u-charles", name: "Charles Pan" },
      },
      words: "Should this be a setting?",
      at: 1,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  revision: 1,
};

const PLAN: Task = {
  ...DOCUMENT_TASK,
  id: "plan-1",
  description: { body: "## Goal\n\nAn invite is a single-use link.", assumptions: [] },
};

const roots: Root[] = [];

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installEditorLayout();
  Object.defineProperty(window, "luke", {
    configurable: true,
    value: {
      act: (_request: AnyAct): Promise<FakeActAnswer> =>
        Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT }),
      recordSurfaceEvent: () => undefined,
    },
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  act(() => windowRoot?.unmount());
  windowRoot = undefined;
  document.body.innerHTML = "";
  window.localStorage.clear();
});

interface Identity {
  readonly id?: string;
  readonly email: string;
}

const DEAN = { id: "u-dean", email: "dean@example.com" } as const;

function SignedIn({ account }: { account: Identity }): null {
  useDraftsOwner(account);

  return null;
}

let windowRoot: Root | undefined;

function signIn(account: Identity): void {
  windowRoot ??= createRoot(document.createElement("div"));
  const root = windowRoot;
  act(() => root.render(createElement(SignedIn, { account })));
}

function drawn(
  landing: () => Promise<boolean>,
  asked: DescriptionCommentActionRequest[] = [],
  account: Identity = DEAN,
): HTMLElement {
  const control: DescriptionCommentsControl = {
    taskId: "plan-1",
    threads: [THREAD],
    read: true,
    failed: false,
    onRetry: () => undefined,
    notes: new Map(),
    start: async () => ({ note: "not in this test" }),
    act: async (_thread, action) => {
      asked.push(action);

      return landing();
    },
  };

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const draw = (reader: Identity) => {
    const tab = createElement(DescriptionBody, {
      task: PLAN,
      reader: { readerId: reader.id },
      sectionLinks: { workspace: "acme", onOpen: () => undefined, reveal: undefined },
    });

    const tree = createElement(
      DescriptionCommentsProvider,
      { value: control },
      createElement(CommentFocusScope, { reveal: undefined, children: tab }),
    );

    const surface = withQueryClient(tree);
    signIn(reader);
    act(() => root.render(surface));
  };

  draw(account);
  act(() => container.querySelector<HTMLButtonElement>(".comments-toggle button")?.click());
  redrawAs = draw;

  return (
    container.querySelector<HTMLElement>(`.comment-card[data-thread="${THREAD_ID}"]`) ??
    assert.fail("no card")
  );
}

let redrawAs: (account: Identity) => void = () => assert.fail("nothing drawn");

async function attachFile(card: HTMLElement, name: string): Promise<void> {
  const picker =
    card.querySelector<HTMLInputElement>('.comment-field input[type="file"]') ??
    assert.fail("no file picker");

  Object.defineProperty(picker, "files", {
    configurable: true,
    value: [new File([`${name}\n`], name, { type: "text/plain" })],
  });
  act(() => {
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });

  for (let round = 0; round < 4; round += 1) await act(() => Promise.resolve());
}

function heldFiles(card: HTMLElement): (string | null)[] {
  const field = card.querySelector(".comment-field") ?? assert.fail("no reply field");
  const row = [...field.querySelectorAll('[aria-label="Attached files"] > li')];
  const inWords = [...field.querySelectorAll('[data-chip="fileChip"] [aria-label^="Open "]')];

  return [
    ...row.map(attachmentChipName),
    ...inWords.map((chip) => chip.getAttribute("aria-label")?.slice("Open ".length) ?? null),
  ];
}

test("a refused reply goes back above the words typed while it was out, and neither is dropped", async () => {
  const answer = Promise.withResolvers<boolean>();
  writeExperiments(NO_EXPERIMENTS);
  const card = drawn(() => answer.promise);
  const field = composerEditor(card);
  writeInComposer(field, "Not for v1.");
  pressInComposer(field, "Enter");
  assert.equal(composerWords(field), "", "the field empties as the words are sent");

  writeInComposer(field, "Ask Charles first.");
  await act(async () => answer.resolve(false));

  assert.equal(composerWords(field), "Not for v1.\n\nAsk Charles first.");
});

test("a refused reply's files go back before the files added while it was out", async () => {
  const answer = Promise.withResolvers<boolean>();
  writeExperiments(NO_EXPERIMENTS);
  const card = drawn(() => answer.promise);
  const field = composerEditor(card);
  writeInComposer(field, "Like this.");
  await attachFile(card, "before.txt");
  pressInComposer(field, "Enter");
  assert.deepEqual(heldFiles(card), [], "the files go with the words");

  await attachFile(card, "after.txt");
  await act(async () => answer.resolve(false));

  assert.deepEqual(heldFiles(card), ["before.txt", "after.txt"]);
  assert.equal(composerWords(field), "Like this. [File: before.txt]\n\n[File: after.txt] ");
});

async function refusedBesideNewer(refused: string, newer: string, account: Identity = DEAN) {
  const answer = Promise.withResolvers<boolean>();
  const asked: DescriptionCommentActionRequest[] = [];
  writeExperiments(NO_EXPERIMENTS);
  const landing = () => (asked.length === 1 ? answer.promise : Promise.resolve(true));
  const card = drawn(landing, asked, account);
  const field = composerEditor(card);
  writeInComposer(field, refused);
  pressInComposer(field, "Enter");
  writeInComposer(field, newer);
  await act(async () => answer.resolve(false));

  return {
    card,
    field,
    asked,
    redraw: (account?: Identity) => drawn(landing, asked, account),
  };
}

function keys(asked: readonly DescriptionCommentActionRequest[]): (string | undefined)[] {
  return asked.map((each) => ("clientKey" in each ? each.clientKey : undefined));
}

const TOO_LONG = {
  REFUSED: `Not for v1. ${"a".repeat(5_000)}`,
  NEWER: "b".repeat(DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS - 1_000),
} as const;

test("a refused reply too long to go back beside the newer words stands apart as not sent, outlasting its field, its Retry sending it under its key", async () => {
  const drawnFirst = await refusedBesideNewer(TOO_LONG.REFUSED, TOO_LONG.NEWER);
  assert.equal(
    composerWords(drawnFirst.field),
    TOO_LONG.NEWER,
    "the newer words stay in the box as typed",
  );
  assert.ok(drawnFirst.card.querySelector("[data-unsent]"), "the refused reply is marked not sent");

  for (const root of roots.splice(0)) act(() => root.unmount());
  const other = drawnFirst.redraw({ id: "u-charles", email: "charles@example.com" });
  assert.equal(
    other.querySelector("[data-unsent]") === null,
    true,
    "another reader in the window sees none",
  );

  for (const root of roots.splice(0)) act(() => root.unmount());
  const card = drawnFirst.redraw();
  const line = card.querySelector("[data-unsent]") ?? assert.fail("no line marked as not sent");
  assert.ok(line.textContent?.includes("Not for v1."));
  const retry = [...line.querySelectorAll("button")].find((each) => each.textContent === "Retry");
  assert.ok(retry, "the line offers Retry");

  await act(async () => retry.click());
  const [first, again] = keys(drawnFirst.asked);
  assert.ok(first !== undefined);
  assert.equal(again, first, "Retry sends under the refused send's key");
  assert.equal(
    card.querySelector("[data-unsent]") === null,
    true,
    "and the line goes once it is sent",
  );
  assert.equal(composerWords(card), TOO_LONG.NEWER);
});

test("words written again after a not-sent reply is discarded go under a new key", async () => {
  const { card, field, asked } = await refusedBesideNewer(TOO_LONG.REFUSED, TOO_LONG.NEWER);
  const line = card.querySelector("[data-unsent]") ?? assert.fail("no line marked as not sent");

  const discard = [...line.querySelectorAll("button")].find(
    (each) => each.textContent === "Discard",
  );

  assert.ok(discard, "the line offers Discard");
  act(() => discard.click());

  const confirm = [
    ...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button'),
  ]
    .filter((each): each is HTMLButtonElement => each instanceof HTMLButtonElement)
    .find((each) => each.textContent === "Discard comment");

  assert.ok(confirm, "Discard asks first");
  await act(async () => confirm.click());
  assert.equal(card.querySelector("[data-unsent]") === null, true, "the line goes once discarded");

  writeInComposer(field, TOO_LONG.REFUSED);
  pressInComposer(field, "Enter");
  await act(async () => undefined);
  const [first, again] = keys(asked);
  assert.ok(first !== undefined && again !== undefined);
  assert.notEqual(again, first);
});

test("a reply refused while only the reader's address was known stands with its file and its Retry once their identity learns its id", async () => {
  const answer = Promise.withResolvers<boolean>();
  const asked: DescriptionCommentActionRequest[] = [];
  const landing = () => (asked.length === 1 ? answer.promise : Promise.resolve(true));
  writeExperiments(NO_EXPERIMENTS);

  const card = drawn(landing, asked, {
    email: DEAN.email,
  });

  const field = composerEditor(card);
  writeInComposer(field, TOO_LONG.REFUSED);
  await attachFile(card, "invite.txt");
  pressInComposer(field, "Enter");
  writeInComposer(field, TOO_LONG.NEWER);
  await act(async () => answer.resolve(false));
  assert.ok(card.querySelector("[data-unsent]"), "the refused reply is marked not sent");

  redrawAs(DEAN);
  const line = card.querySelector("[data-unsent]") ?? assert.fail("no line marked as not sent");
  assert.ok(line.textContent?.includes("Not for v1."));
  assert.ok(line.querySelector('[aria-label="Open invite.txt"]'), "the file stands in its words");
  const retry = [...line.querySelectorAll("button")].find((each) => each.textContent === "Retry");
  assert.ok(retry, "the line offers Retry");
  await act(async () => retry.click());
  const [first, again] = keys(asked);
  assert.equal(again, first, "Retry sends under the refused send's key");
});
