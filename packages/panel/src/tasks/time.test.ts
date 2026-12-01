// @vitest-environment jsdom

import assert from "node:assert/strict";
import { DESCRIPTION_ACTOR, type Task } from "@repo/features/task-wire";
import { NO_EXPERIMENTS } from "@repo/settings";
import { Time } from "@repo/ui";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";

import { lineWords } from "../testing/actor-line.js";
import { withExperiments } from "../testing/app-state.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { restOn } from "../testing/hint-rest.js";
import { sidebarTaskRow } from "../testing/sidebar-task.js";
import { tasksControl } from "../testing/tasks-control.js";
import { DescriptionBody } from "./description-body.js";

/**
 * relative-time.test.ts -- a save's age reads the same on the task's own
 * "Edited" line as on its sidebar row, and a time hangs its full moment in
 * the window's tooltip.
 */

/** The minute every time here counts from: Mar 1, 2027, 6:00 PM, on the Mac's own clock, far enough past Task descriptions' graduation that a month-old edit is no stale one. */
const NOW = new Date(2027, 2, 1, 18, 0).getTime();

const SECOND = 1_000;
const DANA = { userId: "user-dana", name: "Dana Reyes" };
const DAY = 86_400_000;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

function mount(element: ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withExperiments(NO_EXPERIMENTS, element)));

  return container;
}

/** What the sidebar row and the task's "Edited" line say of a task the developer last saved at `at`. */
function saidOf(at: number) {
  const task: Task = {
    ...DOCUMENT_TASK,
    updatedAt: at,
    lastEdit: { actor: DESCRIPTION_ACTOR.DEVELOPER, at, duringCall: false, by: DANA },
  };

  const row = mount(
    sidebarTaskRow(tasksControl({ tasks: [task] }), task, { now: NOW, onOpen: () => undefined }),
  );

  const body = mount(createElement(DescriptionBody, { task, reader: { readerId: DANA.userId } }));

  return {
    row: row.querySelector(".sidebar-task-time time")?.textContent,
    edited: lineWords(body.querySelector(".description-byline-edited")),
  };
}

test("a description's Edited line says its age as its sidebar row does, a month old as a date", () => {
  // Note that only the date is fixed, so the task's minute reads `NOW` and nothing waits on a timer.
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });

  assert.deepEqual(saidOf(NOW - 10 * SECOND), { row: "now", edited: "Edited now" });
  assert.deepEqual(saidOf(NOW - 3 * DAY), { row: "3d", edited: "Edited 3d ago" });
  assert.deepEqual(saidOf(NOW - 45 * DAY), {
    row: "Jan 15",
    edited: "Edited Jan 15",
  });
});

test("a time hangs its full moment in the window's tooltip, not the system's", () => {
  const at = new Date(2027, 2, 1, 15, 42).getTime();
  const container = mount(createElement(Time, { at, now: NOW }));
  const time = container.querySelector("time");
  assert.ok(time, "the age is a time");
  assert.equal(time.textContent, "2h");
  assert.equal(time.getAttribute("dateTime"), new Date(at).toISOString());
  assert.equal(time.getAttribute("title"), null);

  restOn(time);

  assert.equal(document.querySelector('[role="tooltip"]')?.textContent, "Mar 1, 2027, 3:42 PM");
});
