// @vitest-environment jsdom

import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import {
  SHORTCUT_SUBJECT,
  shortcutActsOn,
  shortcutSubject,
  useShortcutTarget,
} from "./shortcut-target.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PINS: readonly KeyedCommand[] = [APP_COMMAND.PIN];

const TASK = shortcutSubject(SHORTCUT_SUBJECT.TASK, "task-seats");

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function TaskPage(): null {
  useShortcutTarget(TASK, PINS);

  return null;
}

function drawPage(shown: boolean): void {
  act(() => root?.render(createElement(KeptPane, { shown, children: createElement(TaskPage) })));
}

test("a kept page holds its shortcuts only while it is shown", () => {
  root = createRoot(document.createElement("div"));

  drawPage(true);
  expect(shortcutActsOn(APP_COMMAND.PIN, TASK)).toBe(true);

  drawPage(false);
  expect(shortcutActsOn(APP_COMMAND.PIN, TASK)).toBe(false);
});
