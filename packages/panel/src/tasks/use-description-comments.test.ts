// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { useDescriptionComments } from "./use-description-comments.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const TASK_ID = "4d1f6a2e-9b3c-4e8a-a7d5-2c6b0f9e1a34";

const READING = "reading";

const KEPT = "Kept on this device";

const ANSWERED = "Answered by the service";

const SUBJECT = { taskId: TASK_ID } as const;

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

function thread(quote: string): DescriptionCommentThread {
  return {
    id: "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11",
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote,
    section: "Goal",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [],
    createdAt: 1,
    updatedAt: 1,
    revision: 1,
  };
}

function Comments({ onScreen }: { onScreen: boolean }): React.JSX.Element {
  const control = useDescriptionComments(SUBJECT, onScreen);

  return createElement(
    "p",
    null,
    control?.read === true ? control.threads.map((each) => each.quote).join() : READING,
  );
}

function mountComments(applied: boolean, held: string | undefined) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]:
          held === undefined ? {} : { [TASK_ID]: { rows: [thread(held)] } },
        [COMMENT_SUBJECT.PAGE]: {},
      },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.COMMENT_THREAD]: {
          [POOL_INDEX.TASK]: { [TASK_ID]: { rows: [{ ...thread(KEPT), taskId: TASK_ID }] } },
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

  const drawn = (onScreen: boolean) =>
    act(() => root?.render(withQueryClient(createElement(Comments, { onScreen }))));

  drawn(false);

  return { shown, drawn };
}

test.each([
  { applied: true, held: undefined, drawn: KEPT, source: SURFACE_SOURCE.LOCAL },
  { applied: false, held: undefined, drawn: READING, source: undefined },
  { applied: true, held: ANSWERED, drawn: ANSWERED, source: SURFACE_SOURCE.LOCAL },
])(
  "a task's comments draw the threads the device keeps before their held read answers, once the host applied sync-tasks, and the held read's answer over them (applied: $applied, drawn: $drawn)",
  async ({ applied, held, drawn, source }) => {
    const spans: PanelSpan[] = [];
    uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
      frame(performance.now());

      return 0;
    });
    const { shown, drawn: shownNow } = mountComments(applied, held);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
    shownNow(true);
    assert.deepEqual(
      spans.map((span) => span.attributes()?.[SURFACE_OPEN_ATTRIBUTE.SOURCE]),
      source === undefined ? [] : [source],
    );
  },
);
