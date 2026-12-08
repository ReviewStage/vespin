// @vitest-environment jsdom

import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SHELL_MARK, ShellMarks, useShellMark, useShellMarks } from "./shell-marks.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function SidePanelPage(): null {
  useShellMark(SHELL_MARK.SIDE_PANEL);

  return null;
}

function Shell({ panelPageShown }: { panelPageShown: boolean }): React.JSX.Element {
  const marks = useShellMarks();

  return createElement(
    "div",
    { ref: marks.ref, "aria-label": "Shell" },
    createElement(ShellMarks, {
      hold: marks.hold,
      children: createElement(KeptPane, {
        shown: panelPageShown,
        children: createElement(SidePanelPage),
      }),
    }),
  );
}

test("a page kept hidden leaves the shell unmarked until it is shown again", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const shell = () => container.querySelector('[aria-label="Shell"]');

  act(() => root?.render(createElement(Shell, { panelPageShown: true })));
  expect(shell()?.hasAttribute(SHELL_MARK.SIDE_PANEL)).toBe(true);

  act(() => root?.render(createElement(Shell, { panelPageShown: false })));
  expect(shell()?.hasAttribute(SHELL_MARK.SIDE_PANEL)).toBe(false);

  act(() => root?.render(createElement(Shell, { panelPageShown: true })));
  expect(shell()?.hasAttribute(SHELL_MARK.SIDE_PANEL)).toBe(true);
});
