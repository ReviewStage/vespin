// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { Task } from "@repo/features/task-wire";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import type { PanelSpan } from "../panel-spans.js";
import { FIRST_DRAW, installSurfaceOpenRecorder } from "../surface-open-span.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { type TaskDocument, useTaskDocument, useTaskOpenSpan } from "./use-task-document.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const READING = "reading";

const KEPT = "Kept on this device";

const ANSWERED = "Answered by the service";

let root: Root | undefined;

let uninstall: (() => void) | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  uninstall?.();
  uninstall = undefined;
  vi.restoreAllMocks();
});

function described(body: string, updatedAt: number): Task {
  return { ...DOCUMENT_TASK, updatedAt, description: { ...DOCUMENT_TASK.description, body } };
}

function mountDocument(applied: boolean, held: Task | undefined, kept: boolean | undefined) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.HELD_TASK]:
        held === undefined
          ? {}
          : { [held.id]: { rows: { task: held }, ...(kept === true && { kept }) } },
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
    const { rows } = useTaskDocument(DOCUMENT_TASK.id, undefined).read;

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
  { applied: true, held: undefined, kept: undefined, drawn: KEPT },
  { applied: false, held: undefined, kept: undefined, drawn: READING },
  { applied: true, held: described(ANSWERED, 2), kept: true, drawn: KEPT },
  { applied: true, held: described(ANSWERED, 2), kept: undefined, drawn: ANSWERED },
  { applied: true, held: described(ANSWERED, 3), kept: true, drawn: ANSWERED },
])(
  "a task's description draws the row the device keeps once the host applied sync-tasks, over a held read the device kept at the same time, and its held read's answer when that is live or newer (applied: $applied, held kept: $kept, drawn: $drawn)",
  async ({ applied, held, kept, drawn }) => {
    const shown = mountDocument(applied, held, kept);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
  },
);

const READING_DOCUMENT: TaskDocument = { read: {}, local: false, from: undefined, applied: true };

const KEPT_DOCUMENT: TaskDocument = {
  read: { rows: { task: described(KEPT, 2) } },
  local: true,
  from: FIRST_DRAW.STORED,
  applied: true,
};

const ANSWERED_DOCUMENT: TaskDocument = {
  read: { rows: { task: described(ANSWERED, 3) } },
  local: true,
  from: FIRST_DRAW.LIVE,
  applied: true,
};

const FAILED_DOCUMENT: TaskDocument = {
  read: { failed: true },
  local: false,
  from: undefined,
  applied: true,
};

function Opening({ onScreen, document }: { onScreen: boolean; document: TaskDocument }): null {
  useTaskOpenSpan(DOCUMENT_TASK.id, onScreen, document);

  return null;
}

test.each([
  {
    opened: "with its kept row drawn",
    draws: [{ onScreen: true, document: KEPT_DOCUMENT }],
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    opened: "reading, then answered by the service",
    draws: [
      { onScreen: true, document: READING_DOCUMENT },
      { onScreen: true, document: ANSWERED_DOCUMENT },
    ],
    recorded: [{ source: SURFACE_SOURCE.NETWORK }],
  },
  {
    opened: "reading, then drawn from the row the device keeps",
    draws: [
      { onScreen: true, document: READING_DOCUMENT },
      { onScreen: true, document: KEPT_DOCUMENT },
    ],
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    opened: "behind another view until it is shown",
    draws: [
      { onScreen: false, document: KEPT_DOCUMENT },
      { onScreen: true, document: KEPT_DOCUMENT },
    ],
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    opened: "reading, then failed, then answered on a retry",
    draws: [
      { onScreen: true, document: READING_DOCUMENT },
      { onScreen: true, document: FAILED_DOCUMENT },
      { onScreen: true, document: ANSWERED_DOCUMENT },
    ],
    recorded: [],
  },
])(
  "a task page opened $opened times its open only once it is shown and drawn",
  async ({ draws, recorded }) => {
    const spans: PanelSpan[] = [];
    uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
      frame(performance.now());

      return 0;
    });
    root = createRoot(window.document.createElement("div"));

    for (const drawn of draws) {
      await act(async () => root?.render(createElement(Opening, drawn)));
    }

    assert.deepEqual(
      spans.map((span) => {
        const each = span.attributes();

        return {
          source: each?.[SURFACE_OPEN_ATTRIBUTE.SOURCE],
        };
      }),
      recorded,
    );
  },
);
