import "../src/app/app.css";
import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace as ManagerFaceValue,
} from "@repo/features/manager-face";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/panel/manager-face";
import { PullRequestMark } from "@repo/panel/tasks/pull-request-mark";
import { INLINE_REF_FIT, INLINE_REF_LOOK, INLINE_REF_NAME, InlineRef } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const FACE = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.RED };

function drawChip(glyph: ReactNode) {
  const line = document.body.appendChild(document.createElement("p"));
  const root = createRoot(line);

  onTestFinished(() => {
    act(() => root.unmount());
    line.remove();
  });
  act(() =>
    root.render([
      h("span", { key: "before" }, "Before "),
      h(InlineRef, {
        key: "chip",
        look: INLINE_REF_LOOK.PILL,
        fit: INLINE_REF_FIT.FLOW,
        name: INLINE_REF_NAME.WHOLE,
        label: "#128",
        glyph,
        hint: false,
      }),
      h("span", { key: "after" }, " after"),
    ]),
  );

  return line;
}

function glyphBox(glyph: ReactNode) {
  const line = drawChip(glyph);
  const icon = line.querySelector("svg")?.getBoundingClientRect();
  const chip = line.querySelector("[data-look]")?.getBoundingClientRect();

  if (icon === undefined || chip === undefined) throw new Error("Nothing drawn to measure");

  return {
    height: icon.height,
    offCenter: icon.top + icon.height / 2 - (chip.top + chip.height / 2),
  };
}

test("a pull request's mark is sized and centered in its chip like any other glyph", () => {
  const mark = glyphBox(
    h(PullRequestMark, { pullRequest: { number: 128, state: PULL_REQUEST_STATE.OPEN } }),
  );

  expect(mark).toEqual(glyphBox(h(GLYPH.GOAL)));
});

test.each<{ name: string; face: ManagerFaceValue }>([
  { name: "a character", face: FACE },
  { name: "an icon", face: { ...FACE, glyph: "bug" } },
  { name: "an emoji", face: { ...FACE, emoji: "🐛" } },
])(
  "a triple-click selects the whole paragraph through a manager drawn as $name",
  async ({ face }) => {
    const line = drawChip(h(ManagerFace, { face, size: MANAGER_FACE_SIZE.WORDS }));

    for (const side of line.querySelectorAll(":scope > span:not([data-look])")) {
      getSelection()?.removeAllRanges();
      await userEvent.tripleClick(side);

      expect(getSelection()?.toString().trim()).toMatch(/^Before .*#128 after$/su);
    }
  },
);
