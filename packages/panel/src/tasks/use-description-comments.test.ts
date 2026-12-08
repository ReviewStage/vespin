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
import { useDescriptionComments } from "./use-description-comments.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const TASK_ID = "4d1f6a2e-9b3c-4e8a-a7d5-2c6b0f9e1a34";

const READING = "reading";

const KEPT = "Kept on this device";

const KEPT_PAGE = "Kept on this device beside the page";

const ANSWERED = "Answered by the service";

const FAILED = "failed";

const HELD_COMMENTS = {
  NONE: "none",
  KEPT: "kept",
  KEPT_ELSEWHERE: "keptElsewhere",
  ANSWERED: "answered",
  REFUSED: "refused",
} as const;

type HeldThreads = AppHostRead<readonly DescriptionCommentThread[]>;

type HeldComments = (typeof HELD_COMMENTS)[keyof typeof HELD_COMMENTS];

function heldAnswer(held: HeldComments) {
  switch (held) {
    case HELD_COMMENTS.NONE:
      return {};
    case HELD_COMMENTS.KEPT:
      return {
        [TASK_ID]: { rows: [thread(ANSWERED)], kept: true },
      } satisfies Record<string, HeldThreads>;
    case HELD_COMMENTS.KEPT_ELSEWHERE:
      return {
        [TASK_ID]: { rows: [{ ...thread(ANSWERED), id: OTHER_THREAD_ID }], kept: true },
      } satisfies Record<string, HeldThreads>;
    case HELD_COMMENTS.ANSWERED:
      return { [TASK_ID]: { rows: [thread(ANSWERED)] } } satisfies Record<string, HeldThreads>;
    case HELD_COMMENTS.REFUSED:
      return { [TASK_ID]: { failed: true } } satisfies Record<string, HeldThreads>;
  }
}

const OTHER_THREAD_ID = "5b8e2d47-1c9f-4a36-b0e2-7f4d9c1a3e58";

const PAGE_ID = "7c2e9a41-3b5d-4f6e-8a1c-9d0b2e4f6a85";

const SUBJECT = { taskId: TASK_ID } as const;

const PAGE_SUBJECT = { taskId: TASK_ID, pageId: PAGE_ID } as const;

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

function Comments({ onScreen, onPage }: { onScreen: boolean; onPage: boolean }): React.JSX.Element {
  const control = useDescriptionComments(onPage ? PAGE_SUBJECT : SUBJECT, onScreen);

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

function mountComments(applied: boolean, held: HeldComments, shownFirst: boolean, onPage: boolean) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]: heldAnswer(held),
        [COMMENT_SUBJECT.PAGE]: {},
      },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.COMMENT_THREAD]: {
          [POOL_INDEX.TASK]: { [TASK_ID]: { rows: [{ ...thread(KEPT), taskId: TASK_ID }] } },
          [POOL_INDEX.PAGE]: {
            [PAGE_ID]: {
              rows: [{ ...thread(KEPT_PAGE), taskId: TASK_ID, page: { id: PAGE_ID, version: 1 } }],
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

  const drawn = (onScreen: boolean) =>
    act(() => root?.render(withQueryClient(createElement(Comments, { onScreen, onPage }))));

  drawn(shownFirst);

  return { shown, drawn };
}

test.each([
  {
    applied: true,
    held: HELD_COMMENTS.NONE,
    shownFirst: false,
    onPage: false,
    drawn: KEPT,
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    applied: true,
    held: HELD_COMMENTS.NONE,
    shownFirst: true,
    onPage: false,
    drawn: KEPT,
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    applied: true,
    held: HELD_COMMENTS.NONE,
    shownFirst: false,
    onPage: true,
    drawn: KEPT_PAGE,
    recorded: [],
  },
  {
    applied: false,
    held: HELD_COMMENTS.NONE,
    shownFirst: false,
    onPage: false,
    drawn: READING,
    recorded: [],
  },
  {
    applied: true,
    held: HELD_COMMENTS.KEPT,
    shownFirst: false,
    onPage: false,
    drawn: KEPT,
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    applied: true,
    held: HELD_COMMENTS.KEPT_ELSEWHERE,
    shownFirst: false,
    onPage: false,
    drawn: ANSWERED,
    recorded: [{ source: SURFACE_SOURCE.MIXED }],
  },
  {
    applied: true,
    held: HELD_COMMENTS.ANSWERED,
    shownFirst: false,
    onPage: false,
    drawn: ANSWERED,
    recorded: [{ source: SURFACE_SOURCE.LOCAL }],
  },
  {
    applied: true,
    held: HELD_COMMENTS.REFUSED,
    shownFirst: false,
    onPage: false,
    drawn: FAILED,
    recorded: [],
  },
])(
  "a task's comments, and a page's, draw the threads the device keeps over a held read the device kept too where they hold its every thread, once the host applied sync-tasks, and the held read's live answer or refusal over them (applied: $applied, shown first: $shownFirst, on a page: $onPage, drawn: $drawn)",
  async ({ applied, held, shownFirst, onPage, drawn, recorded }) => {
    const spans: PanelSpan[] = [];
    uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
      frame(performance.now());

      return 0;
    });
    const { shown, drawn: shownNow } = mountComments(applied, held, shownFirst, onPage);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
    shownNow(true);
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
