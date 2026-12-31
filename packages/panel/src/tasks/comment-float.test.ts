// @vitest-environment jsdom

import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { holdMotion, releaseMotion } from "../testing/motion-held.js";
import { COMMENT_FLOAT, CommentFloat } from "./comment-float.js";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  releaseMotion();
  document.body.replaceChildren();
});

type Kind =
  | { readonly kind: typeof COMMENT_FLOAT.THREADS; readonly locked: boolean }
  | { readonly kind: typeof COMMENT_FLOAT.NEW };

function draw(kind: Kind, held = false) {
  holdMotion();
  const onClose = vi.fn();

  const props: ComponentProps<typeof CommentFloat> = {
    ...kind,
    open: true,
    anchor: () => undefined,
    onClose,
    children: (close) =>
      createElement("button", { type: "button", "data-held": held, onClick: close }, "Cancel"),
  };

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(createElement(CommentFloat, props)));

  return onClose;
}

function pressOn(attributes: Record<string, string>): void {
  const outside = document.body.appendChild(document.createElement("div"));

  for (const [name, value] of Object.entries(attributes)) outside.setAttribute(name, value);
  act(() => void outside.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
}

const THREADS = { kind: COMMENT_FLOAT.THREADS, locked: false } as const;
const LOCKED = { kind: COMMENT_FLOAT.THREADS, locked: true } as const;
const NEW = { kind: COMMENT_FLOAT.NEW } as const;

test.each([{ kind: THREADS }, { kind: NEW }])(
  "a press in a menu, a dialog, or on a pin keeps the $kind.kind card open, and one outside closes it",
  ({ kind }) => {
    const onClose = draw(kind);

    for (const kept of [{ role: "menu" }, { role: "dialog" }, { class: "page-comment-pin" }]) {
      pressOn(kept);
    }

    expect(onClose).not.toHaveBeenCalled();
    pressOn({});
    expect(onClose).toHaveBeenCalledOnce();
  },
);

test.each([
  { state: "unlocked", kind: THREADS, closes: 2 },
  { state: "locked", kind: LOCKED, closes: 0 },
])("a press outside and the card's own close call onClose $closes times while $state", (each) => {
  const onClose = draw(each.kind);
  pressOn({});
  act(() => document.querySelector("button")?.click());
  expect(onClose).toHaveBeenCalledTimes(each.closes);
});

test("a new comment holding a file outlasts a press outside, and its Cancel still closes it", () => {
  const onClose = draw(NEW, true);
  pressOn({});
  expect(onClose).not.toHaveBeenCalled();
  act(() => document.querySelector("button")?.click());
  expect(onClose).toHaveBeenCalledOnce();
});
