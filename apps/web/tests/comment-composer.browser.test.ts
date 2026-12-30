import "../src/app/app.css";
import {
  COMMENT_FIELD,
  COMMENT_MODE,
  COMMENT_REVIEW,
  CommentComposer,
  NO_REVIEW,
} from "@repo/panel/tasks/comment-composer";
import { useMessageBox } from "@repo/panel/tasks/message-box";
import { fakeActPort } from "@repo/panel/testing/app-bridge";
import { handState } from "@repo/panel/testing/app-state";
import { settle, withQueryClient } from "@repo/panel/testing/copy-feedback";
import { act, type ComponentProps, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const WORDS = "Tighten this gap";

const NEVER_HEARD = { get: () => WORDS, subscribe: () => ({ unsubscribe: () => undefined }) };

const noop = () => undefined;

type Props = ComponentProps<typeof CommentComposer>;

type Mode = Props["mode"];

type Kind = Props["field"]["kind"];

type Review = Props["review"];

const START: Review = { kind: COMMENT_REVIEW.CAN_START, onStart: noop };

const OPEN: Review = { kind: COMMENT_REVIEW.OPEN, addLabel: "Add to review" };

const ADDS: Review = {
  kind: COMMENT_REVIEW.ADDS,
  addLabel: "Add to review",
  onAdd: noop,
  nowLabel: "Post immediately",
  onNow: noop,
};

function Composer({ mode, kind, review }: { mode: Mode; kind: Kind; review: Review }) {
  const box = useMessageBox({
    draft: NEVER_HEARD,
    setDraft: noop,
    placeholder: "Comment",
    label: "Comment",
    maxLength: 1000,
    onSubmit: noop,
  });

  const rest = {
    ...(mode === COMMENT_MODE.EDIT ? { mode, onCancel: noop } : { mode }),
    send: { label: "Send", empty: false, held: false },
  };

  if (kind === COMMENT_FIELD.MESSAGE) {
    return h(CommentComposer, { ...rest, field: { kind, box, words: WORDS }, review });
  }

  if (review.kind === COMMENT_REVIEW.ADDS) throw new Error("A Markdown field adds to no review.");

  return h(CommentComposer, {
    ...rest,
    field: {
      kind,
      label: "Comment",
      placeholder: "Comment",
      value: WORDS,
      onChange: noop,
      onSubmit: noop,
      busy: false,
      suggestion: "const gap = 8;",
    },
    review,
  });
}

const only = (selector: string): HTMLElement => {
  const found = document.querySelectorAll<HTMLElement>(selector);
  const [first] = found;

  if (first === undefined || found.length > 1) {
    throw new Error(`${String(found.length)} of ${selector} drawn`);
  }

  return first;
};

const buttonsIn = (row: string) =>
  [...only(row).querySelectorAll("button")].filter((button) => button.checkVisibility());

const namesIn = (row: string) =>
  buttonsIn(row).map((button) => button.getAttribute("aria-label") ?? button.textContent);

const CASES = Object.values(COMMENT_MODE).flatMap((mode) =>
  Object.values(COMMENT_FIELD).flatMap((kind) =>
    [NO_REVIEW, START, OPEN, ...(kind === COMMENT_FIELD.MESSAGE ? [ADDS] : [])].map((review) => ({
      mode,
      kind,
      review,
      state: review.kind,
    })),
  ),
);

test.each(CASES)(
  "a $mode comment in the $kind field, review $state, is a text row over a toolbar row",
  async (each) => {
    await page.viewport(800, 600);
    fakeActPort({});
    handState({});
    const frame = document.body.appendChild(document.createElement("div"));
    frame.style.width = "480px";
    const root = createRoot(frame);

    onTestFinished(() => {
      act(() => root.unmount());
      document.body.replaceChildren();
    });
    await act(async () => root.render(withQueryClient(h(Composer, each))));
    await settle();
    await expect
      .poll(() => document.querySelector(".comment-composer [contenteditable=true]")?.textContent)
      .toBe(WORDS);

    const composer = only(".comment-composer").getBoundingClientRect();
    const text = only(".comment-composer [contenteditable=true]").getBoundingClientRect();
    const bar = only(".comment-composer .ui-composer-foot-bar").getBoundingClientRect();
    const inner = only(".comment-composer").clientWidth;

    expect(bar.top).toBeGreaterThanOrEqual(text.bottom);
    expect(composer.bottom).toBeGreaterThanOrEqual(bar.bottom);
    expect(text.width).toBe(inner);

    const message = each.kind === COMMENT_FIELD.MESSAGE;
    expect(namesIn(".comment-composer .ui-composer-foot-tools")).toEqual([
      message ? "Attach files" : "Add a suggestion",
    ]);
    expect(namesIn(".comment-composer .ui-composer-foot-end")).toEqual([
      ...(each.review === START ? ["Start a review"] : []),
      ...(message ? ["Dictate"] : []),
      ...(each.mode === COMMENT_MODE.EDIT ? ["Cancel"] : []),
      ...(each.review === ADDS
        ? ["Add to review", "More ways to send"]
        : [each.review === OPEN ? OPEN.addLabel : "Send"]),
    ]);

    const centers = buttonsIn(".comment-composer .ui-composer-foot-bar").map((button) => {
      const { top, height } = button.getBoundingClientRect();

      return Math.round(top + height / 2);
    });

    expect(new Set(centers).size).toBe(1);
  },
);
