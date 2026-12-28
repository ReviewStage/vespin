// @vitest-environment jsdom

import assert from "node:assert/strict";
import { Dialog } from "@repo/ui";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { Activity, act, createElement, type ReactNode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import {
  COMPOSER_INPUT,
  type ComposerEditorHandle,
  type ComposerTrigger,
  type DescriptionEditorHandle,
} from "../description-editor/contract.js";
import { descriptionEditor } from "../description-editor/index.js";
import { installEditorLayout } from "../testing/composer.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import type { BoxWords } from "./box-words.js";
import { ComposerField, ComposerPoolProvider } from "./composer-field.js";

const REVIEWER = "agent-reviewer";

const FIXER = "agent-fixer";

const NO_SKILLS: ReadonlySet<string> = new Set();

const NO_ARIA = {};

interface HeldWords extends BoxWords {
  readonly set: (words: string) => void;
}

let root: Root | undefined;

let focusing = false;

let onMentionTrigger: ((trigger: ComposerTrigger | undefined) => void) | undefined;

let mountedDocument: DescriptionEditorHandle | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  mountedDocument?.destroy();
  mountedDocument = undefined;
  focusing = false;
  onMentionTrigger = undefined;
  disabled.clear();
  vi.useRealTimers();

  for (const words of drafts.values()) words.set("");
  document.body.innerHTML = "";
});

function heldWords(): HeldWords {
  let words = "";
  const listeners = new Set<(words: string) => void>();

  return {
    get: () => words,
    subscribe: (listener) => {
      listeners.add(listener);

      return { unsubscribe: () => listeners.delete(listener) };
    },
    set: (next) => {
      words = next;

      for (const listener of listeners) listener(next);
    },
  };
}

const drafts = new Map([
  [REVIEWER, heldWords()],
  [FIXER, heldWords()],
]);

const editors = new Map<string, { current: ComposerEditorHandle | undefined }>();

function draftOf(owner: string): HeldWords {
  const words = drafts.get(owner);
  assert.ok(words);

  return words;
}

const disabled = new Set<string>();

function Field({ owner }: { owner: string }): React.JSX.Element {
  const editor = useRef<ComposerEditorHandle | undefined>(undefined);
  const room = useRef<HTMLDivElement>(null);
  editors.set(owner, editor);

  return createElement(ComposerField, {
    module: descriptionEditor,
    editor,
    room,
    words: draftOf(owner),
    setDraft: (text: string) => draftOf(owner).set(text),
    placeholder: "Message",
    label: "Message to the agent",
    input: disabled.has(owner) ? COMPOSER_INPUT.DISABLED : COMPOSER_INPUT.EDITABLE,
    maxLength: 2000,
    skills: NO_SKILLS,
    aria: NO_ARIA,
    onKey: () => false,
    onEnter: () => undefined,
    onPasteFiles: () => false,
    onTrigger: () => undefined,
    mentions:
      onMentionTrigger === undefined
        ? undefined
        : {
            onTrigger: onMentionTrigger,
            chip: () => null,
            pasted: () => undefined,
          },
    chip: () => null,
    takesFocus: focusing,
    owner,
  });
}

function shown(owner: string): void {
  act(() => {
    root?.render(
      withQueryClient(
        createElement(ComposerPoolProvider, null, createElement(Field, { key: owner, owner })),
      ),
    );
  });
}

function placed(owner: string, mode: "visible" | "hidden"): void {
  act(() => {
    root?.render(
      withQueryClient(
        createElement(
          ComposerPoolProvider,
          null,
          createElement(Activity, { mode, children: createElement(Field, { owner }) }),
        ),
      ),
    );
  });
}

function quoted(owner: string, words: string): void {
  act(() => {
    editors.get(owner)?.current?.insertQuote(words);
  });
}

function undone(): void {
  const field = document.querySelector(".agent-composer-input[contenteditable]");
  assert.ok(field);

  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
  });
}

function fieldText(): string {
  return document.querySelector(".agent-composer-input[contenteditable]")?.textContent ?? "";
}

test.each([
  { moved: "the pane's field moves between agents", opened: shown },
  {
    moved: "a hidden field changes agent",
    opened: (owner: string) => {
      placed(owner, "hidden");
      placed(owner, "visible");
    },
  },
])("each agent's draft and undo stay its own when $moved", ({ opened }) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  opened(REVIEWER);
  quoted(REVIEWER, "The retry loop never backs off");
  const reviewerDraft = draftOf(REVIEWER).get();
  assert.match(reviewerDraft, /The retry loop never backs off/);

  opened(FIXER);
  assert.equal(fieldText(), "");
  quoted(FIXER, "Cap the retries at five");
  assert.match(draftOf(FIXER).get(), /Cap the retries at five/);
  undone();
  assert.equal(draftOf(FIXER).get(), "");
  assert.equal(draftOf(REVIEWER).get(), reviewerDraft);

  opened(REVIEWER);
  assert.match(fieldText(), /The retry loop never backs off/);
  undone();
  assert.equal(draftOf(REVIEWER).get(), "");
});

test.each([
  {
    away: "another agent's field took its place",
    opened: () => shown(REVIEWER),
    left: () => shown(FIXER),
    back: () => shown(REVIEWER),
  },
  {
    away: "its field was hidden",
    opened: () => placed(REVIEWER, "visible"),
    left: () => placed(REVIEWER, "hidden"),
    back: () => placed(REVIEWER, "visible"),
  },
])(
  "a draft changed while $away comes back with no undo of the old words",
  ({ opened, left, back }) => {
    root = createRoot(document.body.appendChild(document.createElement("div")));

    opened();
    quoted(REVIEWER, "Retry the upload");
    left();
    act(() => draftOf(REVIEWER).set("Sent from another window"));

    back();
    undone();
    assert.equal(draftOf(REVIEWER).get(), "Sent from another window");
  },
);

test("the field focuses on an agent opened from one whose field was disabled", () => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  focusing = true;
  disabled.add(REVIEWER);

  shown(REVIEWER);
  shown(FIXER);
  act(() => vi.advanceTimersToNextFrame());
  act(() => vi.advanceTimersToNextFrame());

  assert.ok(
    document.activeElement === document.querySelector(".agent-composer-input[contenteditable]"),
  );
});

function besideDialog(open: boolean, behind: ReactNode, within: ReactNode): void {
  act(() => {
    root?.render(
      withQueryClient(
        createElement(
          ComposerPoolProvider,
          null,
          createElement(Dialog, { open, title: "Picture", onDismiss: dismissed, children: within }),
          behind,
        ),
      ),
    );
  });
}

const dismissed = vi.fn();

test("a field drawn behind an open dialog leaves the dialog its focus and its Escape", () => {
  dismissed.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  focusing = true;

  besideDialog(true, null, "A picture");
  besideDialog(true, createElement(Field, { owner: REVIEWER }), "A picture");

  expect(document.activeElement?.closest("[role=dialog]")).not.toBeNull();
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  expect(dismissed).toHaveBeenCalledOnce();
});

test.each([
  {
    place: "inside an open dialog",
    drawn: () => {
      besideDialog(true, null, "A picture");
      besideDialog(true, null, createElement(Field, { owner: REVIEWER }));
    },
  },
  {
    place: "as the dialog over it closes",
    drawn: () => {
      besideDialog(true, null, "A picture");
      besideDialog(false, createElement(Field, { owner: REVIEWER }), "A picture");
    },
  },
])("a field drawn $place takes focus", ({ drawn }) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  focusing = true;

  drawn();

  expect(document.activeElement?.matches(".agent-composer-input")).toBe(true);
});

function editorIn(host: HTMLElement): TiptapEditorHTMLElement {
  const element = host.querySelector<TiptapEditorHTMLElement>("[contenteditable]");
  assert.ok(element);

  return element;
}

const BOXES = [
  {
    box: "the message box",
    opened: (host: HTMLElement) => {
      root = createRoot(host);
      shown(REVIEWER);
      quoted(REVIEWER, "Retry the upload");
    },
  },
  {
    box: "a comment box that sends on Enter",
    opened: (host: HTMLElement) => {
      mountedDocument = descriptionEditor.mount(host, {
        markdown: "> Retry the upload",
        focus: true,
        label: "Comment",
        className: "comment",
        sendsOnEnter: true,
        onDraft: () => undefined,
        onFinish: () => undefined,
      });
    },
  },
];

const QUOTE_STARTS = [
  {
    start: "the start of a quote",
    emptied: false,
    after: "opens a line above it",
    quotes: ["Retry the upload"],
  },
  {
    start: "a quote emptied of its words",
    emptied: true,
    after: "takes the line out of the quote",
    quotes: [],
  },
];

test.each(BOXES.flatMap((box) => QUOTE_STARTS.map((start) => ({ ...box, ...start }))))(
  "Shift+Enter at $start in $box $after",
  ({ opened, emptied, quotes }) => {
    installEditorLayout();
    const host = document.body.appendChild(document.createElement("div"));
    opened(host);
    const element = editorIn(host);
    const { editor } = element;
    assert.ok(editor);
    act(() => {
      const caret = Selection.atStart(editor.state.doc);
      const tr = editor.state.tr.setSelection(caret);
      editor.view.dispatch(emptied ? tr.delete(caret.from, caret.$from.end()) : tr);
    });

    act(() => {
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const lines = editor.state.doc.children.map((node) => [node.type.name, node.textContent]);
    assert.deepEqual(lines[0], ["paragraph", ""]);
    assert.deepEqual(
      lines.filter(([type]) => type === "blockquote").map(([, words]) => words),
      quotes,
    );
  },
);

test("composer keeps inline code inside bold, italic, strike, and link without raw backticks", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  shown(REVIEWER);

  const line =
    "**Drop deprecated `inbox_post`** *see `foo`* ~~old `bar`~~ [`store.ts`](https://example.com)";

  quoted(REVIEWER, line);

  const field = document.querySelector(".agent-composer-input[contenteditable]");
  expect(field).not.toBeNull();
  expect(field?.textContent).not.toContain("`");
  expect(field?.querySelector("strong code")?.textContent).toBe("inbox_post");
  expect(field?.querySelector("em code")?.textContent).toBe("foo");
  expect(field?.querySelector("s code")?.textContent).toBe("bar");
  expect(field?.querySelector("a code")?.textContent).toBe("store.ts");
  expect(draftOf(REVIEWER).get()).toBe(`> ${line}\n\n`);
});

test.each([
  {
    selected: "one line",
    draft: "Retry the upload",
    from: "Retry",
    to: "Retry",
    quoted: "> Retry the upload",
    back: "Retry the upload",
  },
  {
    selected: "several lines",
    draft: "Retry the upload\nCap it at five\nThen ship",
    from: "Retry",
    to: "Cap",
    quoted: "> Retry the upload\n> Cap it at five\n\nThen ship",
    back: "Retry the upload\nCap it at five\nThen ship",
  },
  {
    selected: "a quote and the line under it",
    draft: "> Retry the upload\n\nCap it at five",
    from: "Retry",
    to: "Cap",
    quoted: "> Retry the upload\n> Cap it at five",
    back: "Retry the upload\nCap it at five",
  },
])("the Quote button quotes and unquotes $selected", ({ draft, from, to, quoted: want, back }) => {
  installEditorLayout();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  focusing = true;
  draftOf(REVIEWER).set(draft);
  shown(REVIEWER);
  const { editor } = editorIn(host);
  expect.assert(editor);

  const placeOf = (word: string) => {
    let place = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text?.startsWith(word) === true) place = pos;
    });

    return place;
  };

  act(() => {
    editor.view.focus();
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, placeOf(from), placeOf(to) + to.length),
      ),
    );
  });

  const button = () => {
    const found = document.querySelector<HTMLButtonElement>(
      '[role="toolbar"] button[aria-label="Quote"]',
    );

    expect.assert(found);

    return found;
  };

  expect(button().getAttribute("aria-pressed")).toBe("false");
  act(() => button().click());
  expect(draftOf(REVIEWER).get()).toBe(want);
  expect(button().getAttribute("aria-pressed")).toBe("true");
  act(() => button().click());
  expect(draftOf(REVIEWER).get()).toBe(back);
  expect(button().getAttribute("aria-pressed")).toBe("false");
});

test.each([
  { place: "plain text", draft: "Ask @foo", query: "foo" },
  { place: "an indented code block", draft: "    @foo", query: undefined },
  { place: "a code span wrapping a line", draft: "`foo\n@bar`", query: undefined },
])("mention trigger in $place", ({ draft, query }) => {
  installEditorLayout();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  let seen: ComposerTrigger | undefined;
  onMentionTrigger = (trigger) => {
    seen = trigger;
  };

  draftOf(REVIEWER).set(draft);
  shown(REVIEWER);
  const { editor } = editorIn(host);
  expect.assert(editor);
  vi.spyOn(editor.view, "hasFocus").mockReturnValue(true);

  const word = draft.includes("@bar") ? "@bar" : "@foo";
  let caret = 0;
  editor.state.doc.descendants((node, pos) => {
    const offset = node.isText ? (node.text?.indexOf(word) ?? -1) : -1;

    if (offset !== -1) caret = pos + offset + word.length;
  });

  act(() => {
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, caret)),
    );
  });

  expect(seen?.query).toBe(query);
});
