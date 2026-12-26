// @vitest-environment jsdom

import { TASK_RELATION_KIND } from "@repo/features/task-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { type TaskMenus, useTaskMenus } from "./task-repository-menus.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

let menus: TaskMenus | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  menus = undefined;
});

function Probe({
  activeTaskId,
  overviewShown,
  showOverview,
}: {
  activeTaskId: string | undefined;
  overviewShown: boolean;
  showOverview: (taskId: string) => void;
}): null {
  menus = useTaskMenus({ activeTaskId, overviewShown, showOverview });

  return null;
}

test("useTaskMenus switches to overview, sets openMenu, and clears it on close", () => {
  const shown: string[] = [];
  root = createRoot(document.createElement("div"));

  const draw = (activeTaskId: string | undefined, overviewShown: boolean) => {
    act(() =>
      root?.render(
        createElement(Probe, {
          activeTaskId,
          overviewShown,
          showOverview: (id) => shown.push(id),
        }),
      ),
    );
  };

  draw("task-1", false);
  expect(menus?.openMenu).toBeUndefined();

  act(() => menus?.onAddRelation("task-1", TASK_RELATION_KIND.BLOCKED_BY));
  expect(shown).toEqual(["task-1"]);
  expect(menus?.openMenu).toEqual({ taskId: "task-1", kind: TASK_RELATION_KIND.BLOCKED_BY });

  draw("task-1", true);
  expect(menus?.openMenu).toEqual({ taskId: "task-1", kind: TASK_RELATION_KIND.BLOCKED_BY });

  act(() => menus?.onCloseMenu());
  expect(menus?.openMenu).toBeUndefined();

  act(() => menus?.onAddRelation("task-2", TASK_RELATION_KIND.SUB_TASK));
  expect(shown).toEqual(["task-1", "task-2"]);
  expect(menus?.openMenu).toEqual({ taskId: "task-2", kind: TASK_RELATION_KIND.SUB_TASK });

  draw("task-2", true);
  expect(menus?.openMenu).toEqual({ taskId: "task-2", kind: TASK_RELATION_KIND.SUB_TASK });

  draw("task-2", false);
  expect(menus?.openMenu).toBeUndefined();

  draw("task-2", true);
  expect(menus?.openMenu).toBeUndefined();
});
