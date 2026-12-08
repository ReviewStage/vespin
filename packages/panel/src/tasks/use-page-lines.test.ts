// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PageLine } from "@repo/features/page-wire";
import {
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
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
import { usePageLines, usePageOpenSpan } from "./use-page-lines.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const TASK_ID = "4d1f6a2e-9b3c-4e8a-a7d5-2c6b0f9e1a34";

const OLDER_PAGE = "1a6f0c3e-5d2b-4e8a-9c7f-3b1d5e9a2c46";

const NEWER_PAGE = "8e3b7d1a-2c4f-4a6e-b9d0-5f7c1e3a8b92";

const READING = "reading";

const FAILED = "failed";

const HELD_PAGES = { NONE: "none", ANSWERED: "answered", REFUSED: "refused" } as const;

type HeldPages = (typeof HELD_PAGES)[keyof typeof HELD_PAGES];

type HeldLines = AppHostRead<readonly PageLine[]>;

const PLACE = { taskId: TASK_ID } as const;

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

function line(id: string, title: string, at: number): PageLine {
  return { id, title, version: 1, at };
}

function heldAnswer(held: HeldPages) {
  switch (held) {
    case HELD_PAGES.NONE:
      return {};
    case HELD_PAGES.ANSWERED:
      return { [TASK_ID]: { rows: [line(NEWER_PAGE, "Answered", 3)] } } satisfies Record<
        string,
        HeldLines
      >;
    case HELD_PAGES.REFUSED:
      return { [TASK_ID]: { failed: true } } satisfies Record<string, HeldLines>;
  }
}

function Pages({ onScreen, pageId }: { onScreen: boolean; pageId: string }): React.JSX.Element {
  const drawn = usePageLines(PLACE);
  usePageOpenSpan(pageId, onScreen, drawn);

  return createElement(
    "p",
    null,
    drawn.lines?.map((each) => each.title).join() ?? (drawn.failed ? FAILED : READING),
  );
}

function mountPages(applied: boolean, held: HeldPages) {
  const document = stateWith(
    { [SYNC_FAMILY.TASKS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
      [LIVE_READ.PAGES]: { [PAGE_OWNER.TASK]: heldAnswer(held), [PAGE_OWNER.AGENT]: {} },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.PAGE]: {
          [POOL_INDEX.TASK]: {
            [TASK_ID]: {
              rows: [
                { ...line(OLDER_PAGE, "Kept older", 1), taskId: TASK_ID },
                { ...line(NEWER_PAGE, "Kept newer", 2), taskId: TASK_ID },
              ],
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

  const opened = (pageId: string) =>
    act(() => root?.render(withQueryClient(createElement(Pages, { onScreen: true, pageId }))));

  opened(NEWER_PAGE);

  return { shown, opened };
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

function recordSpans(): PanelSpan[] {
  const spans: PanelSpan[] = [];
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });

  return spans;
}

test.each([
  {
    applied: true,
    held: HELD_PAGES.NONE,
    drawn: "Kept newer,Kept older",
    recorded: [{ source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SPINNER }],
  },
  { applied: false, held: HELD_PAGES.NONE, drawn: READING, recorded: [] },
  {
    applied: true,
    held: HELD_PAGES.ANSWERED,
    drawn: "Answered",
    recorded: [{ source: SURFACE_SOURCE.NETWORK, placeholder: SURFACE_PLACEHOLDER.SPINNER }],
  },
  { applied: true, held: HELD_PAGES.REFUSED, drawn: FAILED, recorded: [] },
])(
  "a task's pages draw the pages the device keeps, newest first, while their held read is pending, once the host applied sync-tasks, and the held read's answer or refusal over them (applied: $applied, held: $held)",
  async ({ applied, held, drawn, recorded }) => {
    const spans = recordSpans();
    const { shown } = mountPages(applied, held);

    await vi.waitFor(() => assert.equal(shown.textContent, drawn));
    assert.deepEqual(recordedOf(spans), recorded);
  },
);

test("opening another page of the same list records its own surface.open, timed from the switch", async () => {
  const spans = recordSpans();
  const { shown, opened } = mountPages(true, HELD_PAGES.NONE);

  await vi.waitFor(() => assert.equal(shown.textContent, "Kept newer,Kept older"));
  opened(OLDER_PAGE);

  assert.deepEqual(recordedOf(spans), [
    { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SPINNER },
    { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE },
  ]);
});
