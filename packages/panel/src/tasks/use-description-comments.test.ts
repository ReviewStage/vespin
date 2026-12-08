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
  SURFACE_PLACEHOLDER,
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

const FAILED = "failed";

const REFUSED = { refused: true } as const;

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
    control?.read === true
      ? control.threads.map((each) => each.quote).join()
      : control?.failed === true
        ? FAILED
        : READING,
  );
}

function mountComments(
  applied: boolean,
  held: string | typeof REFUSED | undefined,
  shownFirst: boolean,
) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]:
          held === undefined
            ? {}
            : typeof held === "string"
              ? { [TASK_ID]: { rows: [thread(held)] } }
              : { [TASK_ID]: { failed: true } },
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

  drawn(shownFirst);

  return { shown, drawn };
}

test.each([
  {
    applied: true,
    held: undefined,
    shownFirst: false,
    drawn: KEPT,
    recorded: [{ source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE }],
  },
  {
    applied: true,
    held: undefined,
    shownFirst: true,
    drawn: KEPT,
    recorded: [{ source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.BLANK }],
  },
  { applied: false, held: undefined, shownFirst: false, drawn: READING, recorded: [] },
  {
    applied: true,
    held: ANSWERED,
    shownFirst: false,
    drawn: ANSWERED,
    recorded: [{ source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE }],
  },
  { applied: true, held: REFUSED, shownFirst: false, drawn: FAILED, recorded: [] },
])(
  "a task's comments draw the threads the device keeps while their held read is pending, once the host applied sync-tasks, and the held read's answer or refusal over them (applied: $applied, shown first: $shownFirst, drawn: $drawn)",
  async ({ applied, held, shownFirst, drawn, recorded }) => {
    const spans: PanelSpan[] = [];
    uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
      frame(performance.now());

      return 0;
    });
    const { shown, drawn: shownNow } = mountComments(applied, held, shownFirst);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
    shownNow(true);
    assert.deepEqual(
      spans.map((span) => {
        const each = span.attributes();

        return {
          source: each?.[SURFACE_OPEN_ATTRIBUTE.SOURCE],
          placeholder: each?.[SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER],
        };
      }),
      recorded,
    );
  },
);
