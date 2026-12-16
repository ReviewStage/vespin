// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { INLINE_REF_LOOK, INLINE_REF_NAME, InlineRef, type InlineRefName } from "./inline-ref.js";
import { INLINE_REF_FIT, InlineRefFitScope } from "./inline-ref-fit.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function drawWords(name: InlineRefName, onPress: () => void): HTMLElement {
  const paragraph = document.createElement("p");
  document.body.append(paragraph);
  const root = createRoot(paragraph);
  roots.push(root);

  act(() =>
    root.render(
      createElement(InlineRefFitScope, {
        fit: INLINE_REF_FIT.FLOW,
        children: [
          "Ask ",
          createElement(InlineRef, {
            key: "chip",
            look: INLINE_REF_LOOK.PILL,
            label: "Charles Pan",
            name,
            kind: "person",
            onPress,
            hint: false,
          }),
          " before it ships.",
        ],
      }),
    ),
  );

  return paragraph;
}

function chipOf(paragraph: HTMLElement): HTMLElement {
  const chip = paragraph.querySelector<HTMLElement>(".ui-inline-ref");

  if (chip === null) throw new Error("the chip was not drawn");

  return chip;
}

function selectAcross(paragraph: HTMLElement): void {
  const [before, , after] = paragraph.childNodes;

  if (before === undefined || after === undefined) throw new Error("the words were not drawn");
  const range = document.createRange();
  range.setStart(before, 1);
  range.setEnd(after, 4);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
}

function pressDown(chip: HTMLElement): void {
  act(() => {
    chip.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 1 }));
  });
}

function clickWithPointer(chip: HTMLElement): void {
  act(() => {
    chip.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
}

test.each([INLINE_REF_NAME.NAME, INLINE_REF_NAME.WHOLE])(
  "a %s chip stays shut when a drag selects across it, and a click opens it",
  (name) => {
    const onPress = vi.fn();
    const paragraph = drawWords(name, onPress);
    const chip = chipOf(paragraph);

    pressDown(chip);
    selectAcross(paragraph);
    clickWithPointer(chip);

    expect(onPress).not.toHaveBeenCalled();

    document.getSelection()?.removeAllRanges();
    pressDown(chip);
    clickWithPointer(chip);

    expect(onPress).toHaveBeenCalled();
  },
);

test.each([INLINE_REF_NAME.NAME, INLINE_REF_NAME.WHOLE])(
  "a %s chip opens on a click inside words selected before it",
  (name) => {
    const onPress = vi.fn();
    const paragraph = drawWords(name, onPress);
    const chip = chipOf(paragraph);

    selectAcross(paragraph);
    pressDown(chip);
    clickWithPointer(chip);

    expect(onPress).toHaveBeenCalled();
  },
);

test("a chip in running words copies as its label alone", () => {
  const paragraph = drawWords(INLINE_REF_NAME.WHOLE, () => undefined);

  expect(paragraph.textContent).toBe("Ask Charles Pan before it ships.");
});
