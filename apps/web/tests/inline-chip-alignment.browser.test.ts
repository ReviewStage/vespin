import "../src/app/app.css";
import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { PullRequestMark } from "@repo/panel/tasks/pull-request-mark";
import { INLINE_REF_FIT, INLINE_REF_LOOK, INLINE_REF_NAME, InlineRef } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function glyphBox(glyph: ReactNode): { height: number; offCenter: number } {
  const line = document.body.appendChild(document.createElement("p"));
  const root = createRoot(line);

  onTestFinished(() => {
    act(() => root.unmount());
    line.remove();
  });
  act(() =>
    root.render(
      h(InlineRef, {
        look: INLINE_REF_LOOK.PILL,
        fit: INLINE_REF_FIT.FLOW,
        name: INLINE_REF_NAME.WHOLE,
        label: "#128",
        glyph,
        hint: false,
      }),
    ),
  );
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
