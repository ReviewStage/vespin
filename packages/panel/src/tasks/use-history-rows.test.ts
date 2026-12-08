// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import {
  DESCRIPTION_ACTOR,
  type DescriptionRevisionLine,
  type DescriptionRevisionsAnswer,
} from "@repo/features/task-wire";
import type { AppHostRead } from "@repo/host/app-state";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { useHistoryOpenSpan, useHistoryRows } from "./use-history-rows.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const TASK_ID = "6b2e8f4a-1c3d-4e5f-9a7b-0d2c4e6f8a13";

const READING = "reading";

const FAILED = "failed";

const HELD_HISTORY = { NONE: "none", ANSWERED: "answered", REFUSED: "refused" } as const;

type HeldHistory = (typeof HELD_HISTORY)[keyof typeof HELD_HISTORY];

type HeldRevisions = AppHostRead<DescriptionRevisionsAnswer>;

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

function revision(seq: number): DescriptionRevisionLine {
  return {
    seq,
    lastEdit: { actor: DESCRIPTION_ACTOR.DEVELOPER, at: seq * 10, duringCall: false },
    startedAt: seq * 10 - 5,
    changes: 1,
  };
}

function heldAnswer(held: HeldHistory) {
  switch (held) {
    case HELD_HISTORY.NONE:
      return {};
    case HELD_HISTORY.ANSWERED:
      return { [TASK_ID]: { rows: { revisions: [revision(9)] } } } satisfies Record<
        string,
        HeldRevisions
      >;
    case HELD_HISTORY.REFUSED:
      return { [TASK_ID]: { failed: true } } satisfies Record<string, HeldRevisions>;
  }
}

function History({ onScreen }: { onScreen: boolean }): React.JSX.Element {
  const drawn = useHistoryRows(TASK_ID);
  useHistoryOpenSpan(TASK_ID, onScreen, drawn);

  return createElement(
    "p",
    null,
    drawn.rows?.revisions.map((each) => each.seq).join() ?? (drawn.failed ? FAILED : READING),
  );
}

function mountHistory(applied: boolean, held: HeldHistory) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.HISTORY]: heldAnswer(held),
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.REVISION]: {
          [POOL_INDEX.TASK]: {
            [TASK_ID]: {
              rows: [{ id: TASK_ID, revisions: [revision(2), revision(1)], earlier: 1 }],
            },
          },
        },
      },
    },
  );

  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(document)),
    onAppState: () => () => undefined,
  });
  fakeActPort({});

  const shown = window.document.createElement("div");
  root = createRoot(shown);
  act(() => root?.render(withQueryClient(createElement(History, { onScreen: true }))));

  return shown;
}

function recordSpans(): PanelSpan[] {
  const spans: PanelSpan[] = [];
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });

  return spans;
}

function recordedOf(spans: readonly PanelSpan[]) {
  return spans.map((span) => {
    const each = span.attributes();

    return {
      source: each?.[SURFACE_OPEN_ATTRIBUTE.SOURCE],
      placeholder: each?.[SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER],
    };
  });
}

test.each([
  {
    applied: true,
    held: HELD_HISTORY.NONE,
    drawn: "2,1",
    recorded: [{ source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON }],
  },
  { applied: false, held: HELD_HISTORY.NONE, drawn: READING, recorded: [] },
  {
    applied: true,
    held: HELD_HISTORY.ANSWERED,
    drawn: "9",
    recorded: [{ source: SURFACE_SOURCE.NETWORK, placeholder: SURFACE_PLACEHOLDER.SKELETON }],
  },
  { applied: true, held: HELD_HISTORY.REFUSED, drawn: FAILED, recorded: [] },
])(
  "a task's history draws the revisions the device keeps while its held read is pending, once the host applied sync-tasks, and the held read's answer or refusal over them (applied: $applied, held: $held)",
  async ({ applied, held, drawn, recorded }) => {
    const spans = recordSpans();
    const shown = mountHistory(applied, held);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
    assert.deepEqual(recordedOf(spans), recorded);
  },
);
