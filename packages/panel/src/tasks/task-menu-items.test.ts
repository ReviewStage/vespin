// @vitest-environment jsdom

import { KeptPane } from "@repo/ui";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useOfferTaskRename, useTaskRenameOffer } from "./task-menu-items.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TASK_A = "task-a";

const TASK_B = "task-b";

const BEGIN = (): void => undefined;

let root: Root | undefined;

let offeredTaskId: string | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function TaskPage({ taskId }: { taskId: string }): null {
  useOfferTaskRename(taskId, BEGIN);

  return null;
}

function Palette(): null {
  offeredTaskId = useTaskRenameOffer()?.taskId;

  return null;
}

function drawPages(onScreen: string): void {
  const page = (taskId: string) =>
    createElement(KeptPane, {
      key: taskId,
      shown: taskId === onScreen,
      children: createElement(TaskPage, { taskId }),
    });

  act(() =>
    root?.render(createElement(Fragment, null, page(TASK_A), page(TASK_B), createElement(Palette))),
  );
}

test("the kept page shown again offers its rename after another page was shown", () => {
  root = createRoot(document.createElement("div"));

  drawPages(TASK_A);
  drawPages(TASK_B);
  expect(offeredTaskId).toBe(TASK_B);

  drawPages(TASK_A);
  expect(offeredTaskId).toBe(TASK_A);
});
