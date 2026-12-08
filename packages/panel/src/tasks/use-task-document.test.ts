// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { Task } from "@repo/features/task-wire";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { useTaskDocument } from "./use-task-document.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const READING = "reading";

const KEPT = "Kept on this device";

const ANSWERED = "Answered by the service";

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

function described(body: string, updatedAt: number): Task {
  return { ...DOCUMENT_TASK, updatedAt, description: { ...DOCUMENT_TASK.description, body } };
}

function mountDocument(applied: boolean, held: Task | undefined) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.HELD_TASK]: held === undefined ? {} : { [held.id]: { rows: { task: held } } },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.TASK_RECORD]: {
          [POOL_INDEX.TASK]: { [DOCUMENT_TASK.id]: { rows: [described(KEPT, 2)] } },
        },
      },
    },
  );

  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(document)),
    onAppState: () => () => undefined,
  });
  fakeActPort({});

  function Document() {
    const { rows } = useTaskDocument(DOCUMENT_TASK.id, undefined);

    return createElement(
      "p",
      null,
      rows !== undefined && "task" in rows ? rows.task.description.body : READING,
    );
  }

  const shown = window.document.createElement("div");
  root = createRoot(shown);
  act(() => root?.render(withQueryClient(createElement(Document))));

  return shown;
}

test.each([
  { applied: true, held: undefined, drawn: KEPT },
  { applied: false, held: undefined, drawn: READING },
  { applied: true, held: described(ANSWERED, 3), drawn: ANSWERED },
])(
  "a task's description draws the row the device keeps before its held read answers, once the host applied sync-tasks, and a newer answer over it (applied: $applied, drawn: $drawn)",
  async ({ applied, held, drawn }) => {
    const shown = mountDocument(applied, held);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
  },
);
