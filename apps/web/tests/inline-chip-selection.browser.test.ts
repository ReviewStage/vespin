import "../src/app/app.css";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace as ManagerFaceValue,
} from "@repo/features/manager-face";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/panel/manager-face";
import { INLINE_REF_FIT, INLINE_REF_LOOK, InlineRef } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const FACE = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.RED };

function drawParagraph(face: ManagerFaceValue) {
  const paragraph = document.body.appendChild(document.createElement("p"));
  const root = createRoot(paragraph);

  onTestFinished(() => {
    act(() => root.unmount());
    paragraph.remove();
  });
  act(() =>
    root.render([
      h("span", { key: "before" }, "Before "),
      h(InlineRef, {
        key: "chip",
        look: INLINE_REF_LOOK.PILL,
        fit: INLINE_REF_FIT.FLOW,
        label: "Bug Fixer",
        glyph: h(ManagerFace, { face, size: MANAGER_FACE_SIZE.WORDS }),
        hint: false,
      }),
      h("span", { key: "after" }, " after"),
    ]),
  );

  return paragraph;
}

test.each<{ name: string; face: ManagerFaceValue }>([
  { name: "a character", face: FACE },
  { name: "an icon", face: { ...FACE, glyph: "bug" } },
  { name: "an emoji", face: { ...FACE, emoji: "🐛" } },
])(
  "a triple-click selects the whole paragraph through a manager drawn as $name",
  async ({ face }) => {
    const paragraph = drawParagraph(face);

    for (const side of paragraph.querySelectorAll(":scope > span:not([data-look])")) {
      getSelection()?.removeAllRanges();
      await userEvent.tripleClick(side);

      expect(getSelection()?.toString().trim()).toMatch(/^Before .*Bug Fixer after$/su);
    }
  },
);
