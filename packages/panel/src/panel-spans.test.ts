// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { TaskSummary } from "@repo/features/task-wire";
import { HELD_STANDING } from "@repo/host/held-read";
import { ListRow } from "@repo/ui";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
  beginPanelSpan,
  endWindowSpanOnFirstDraw,
  installPanelSpanRecorder,
  leaveWindowSpan,
  markWindowStart,
  PANEL_SPAN,
  type PanelSpan,
  useKeystrokeSpans,
} from "./panel-spans.js";
import { SHELL_ROOM } from "./shell-room.js";
import { useInboxItemOpenSpan, useInboxOpenSpan } from "./tasks/use-inbox-spans.js";
import type { TasksControl } from "./tasks/use-tasks-tab.js";
import { fakeActPortAnswering } from "./testing/app-bridge.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { drawnSidebar, sidebarProps } from "./testing/desktop-sidebar.js";
import { clicked, keyPressed, reportEventTiming } from "./testing/event-timing.js";
import { tasksControl } from "./testing/tasks-control.js";

/**
 * panel-spans.test.ts -- what the window times of its own start, of a key pressed in a timed box, and of a list row pressed: its start to its first surface drawn and to the sidebar's first task list read, each once, a keystroke to the paint after it, saying how long it waited and nothing of the key, and a row's press to the paint after it, split three ways.
 *
 * The browser's Event Timing is answered by the test (`testing/event-timing.ts`); the clock is a fake date.
 */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** The one task the sidebar's first read lists. */
const INVITES: TaskSummary = {
  id: "0a1b2c3d-0000-4000-8000-100000000001",
  workspaceId: "0a1b2c3d-0000-4000-8000-000000000001",
  name: "Invite expiry",
  createdAt: 1,
  updatedAt: 2,
  repository: "acme/relay",
};

const roots: Root[] = [];

/** What the window recorded, each span as a caller reads it. */
let spans: PanelSpan[] = [];
let uninstall: () => void = () => undefined;

beforeEach(() => {
  spans = [];
  reportEventTiming();
  uninstall = installPanelSpanRecorder((span) => spans.push(span));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(5_000_000);
  fakeActPortAnswering(() => Promise.resolve(undefined));
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  uninstall();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Lets an observer's report, and an effect's, land. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

/** Each span recorded, by its name, how long it waited, and what it measured. */
function recorded(): { name: string; startedAt: number; waited: number; measured: object }[] {
  return spans.map((span) => ({
    name: span.name,
    startedAt: span.startedAt,
    waited: span.endedAt - span.startedAt,
    measured: span.attributes(),
  }));
}

/** The sidebar drawn over `tasks`, and what draws it again over the next. */
async function sidebarOver(tasks: TasksControl): Promise<(next: TasksControl) => Promise<void>> {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const draw = async (next: TasksControl) => {
    act(() =>
      root.render(withQueryClient(drawnSidebar({ ...sidebarProps(next), room: SHELL_ROOM.WIDE }))),
    );
    await settle();
  };

  await draw(tasks);

  return draw;
}

/** The tasks posted through a `HeldMessageChannel` and not yet run, oldest first. */
const posted: (() => void)[] = [];

/** The port a `HeldMessageChannel` hears its messages on. */
interface HeldPort {
  onmessage: (() => void) | null;
  close: () => void;
}

/** A `MessageChannel` whose messages arrive only when the test runs what was posted, as the task after a frame does once that frame is done. */
class HeldMessageChannel {
  readonly port1: HeldPort = { onmessage: null, close: () => undefined };

  readonly port2 = {
    postMessage: () => {
      posted.push(() => this.port1.onmessage?.());
    },
  };
}

/** A box whose keystrokes are timed under `name` while it stands. */
function TimedBox({ name }: { name: Parameters<typeof useKeystrokeSpans>[0] }): React.JSX.Element {
  return createElement("div", { ref: useKeystrokeSpans(name) }, createElement("p"));
}

test("the window's first paint is timed from its start to the first surface drawn into its root, and only once", async () => {
  const rootElement = document.body.appendChild(document.createElement("div"));
  markWindowStart();
  endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);

  vi.setSystemTime(5_000_420);
  await settle();
  assert.deepEqual(recorded(), [], "nothing is drawn yet");
  rootElement.append(document.createElement("main"));
  await settle();
  vi.setSystemTime(5_000_900);
  rootElement.append(document.createElement("aside"));
  await settle();

  assert.deepEqual(recorded(), [
    { name: PANEL_SPAN.WINDOW_FIRST_PAINT, startedAt: 5_000_000, waited: 420, measured: {} },
  ]);
});

test("a window whose first surface fails, its fallback drawn and the failure reported as it commits, has no first paint", async () => {
  const rootElement = document.body.appendChild(document.createElement("div"));
  markWindowStart();
  endWindowSpanOnFirstDraw(rootElement, PANEL_SPAN.WINDOW_FIRST_PAINT);

  vi.setSystemTime(5_000_300);
  rootElement.append(document.createElement("section"));
  leaveWindowSpan(PANEL_SPAN.WINDOW_FIRST_PAINT);
  await settle();

  assert.deepEqual(recorded(), []);
});

test("the window's first usable screen is timed from its start to the sidebar's first task list drawn, saying how many tasks it held, once", async () => {
  markWindowStart();
  const reading = tasksControl({ listRead: false, tasks: [INVITES] });
  const draw = await sidebarOver(reading);
  assert.deepEqual(recorded(), [], "the list is still being read");

  vi.setSystemTime(5_001_300);
  await draw({ ...reading, listStanding: HELD_STANDING.KEPT });
  vi.setSystemTime(5_009_000);
  await draw({ ...reading, listStanding: HELD_STANDING.LIVE });

  assert.deepEqual(recorded(), [
    {
      name: PANEL_SPAN.WINDOW_FIRST_USABLE,
      startedAt: 5_000_000,
      waited: 1_300,
      measured: { "window.task_count": 1 },
    },
  ]);
});

test.each([
  { case: "whose first task list read fails, through its Retry", signedIn: true, failed: true },
  { case: "opening signed out, through its sign-in", signedIn: false, failed: false },
])("a window $case is not timed", async ({ signedIn, failed }) => {
  markWindowStart();
  const opened = tasksControl({ signedIn, listRead: false, listFailed: failed });
  const draw = await sidebarOver(opened);

  vi.setSystemTime(5_030_000);
  await draw({ ...opened, signedIn: true, listStanding: HELD_STANDING.LIVE });

  assert.deepEqual(recorded(), []);
});

test("a key pressed in a timed box is timed to the paint after it, on the wall's clock however long the Mac slept, saying how long it waited and ran, and a key pressed elsewhere is not", async () => {
  // The page's clock reads 2 s at the wall's 5,000 s, whatever its origin says, as after a sleep.
  vi.spyOn(performance, "now").mockReturnValue(2_000);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(TimedBox, { name: PANEL_SPAN.KEYSTROKE_COMPOSER })));
  const inside = document.querySelector("p");
  assert.ok(inside);

  keyPressed(inside, {
    startTime: 1_000,
    processingStart: 1_012,
    processingEnd: 1_040,
    duration: 72,
  });
  keyPressed(document.body, {
    startTime: 2_000,
    processingStart: 2_001,
    processingEnd: 2_300,
    duration: 320,
  });

  assert.deepEqual(recorded(), [
    {
      name: PANEL_SPAN.KEYSTROKE_COMPOSER,
      startedAt: 4_999_000,
      waited: 72,
      measured: { "keystroke.input_delay_ms": 12, "keystroke.processing_ms": 28 },
    },
  ]);
});

test("a slow key is split past its handlers at the frame that drew it, beside the display's refresh interval", () => {
  // The page's clock is the test's, and each animation frame runs when the test lets it, at the time it says.
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal("MessageChannel", HeldMessageChannel);
  const frames: FrameRequestCallback[] = [];

  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frames.push(frame);

    return frames.length;
  });

  const frameAt = (at: number) => {
    clock = at;

    for (const frame of frames.splice(0)) frame(at);
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(TimedBox, { name: PANEL_SPAN.KEYSTROKE_COMPOSER })));
  const inside = document.querySelector("p");
  assert.ok(inside);
  const key = new KeyboardEvent("keydown", { bubbles: true });
  inside.dispatchEvent(key);
  const pressed = key.timeStamp;

  // Its handlers end 9 ms in, its frame starts at 14 ms and its work there ends at 20 ms, and the paint lands at 32 ms.
  frameAt(pressed + 14);
  clock = pressed + 20;

  for (const task of posted.splice(0)) task();
  keyPressed(inside, {
    startTime: pressed,
    processingStart: pressed + 3,
    processingEnd: pressed + 9,
    duration: 32,
  });
  // The display's next frames come 8 ms apart, one dropped between the last two.
  frameAt(pressed + 40);
  frameAt(pressed + 48);
  frameAt(pressed + 64);

  assert.deepEqual(
    recorded().map(({ name, waited, measured }) => ({ name, waited, measured })),
    [
      {
        name: PANEL_SPAN.KEYSTROKE_COMPOSER,
        waited: 32,
        measured: {
          "keystroke.input_delay_ms": 3,
          "keystroke.processing_ms": 6,
          "keystroke.frame_wait_ms": 5,
          "keystroke.frame_main_ms": 6,
          "keystroke.present_ms": 12,
          "keystroke.refresh_interval_ms": 8,
        },
      },
    ],
  );
});

test("a box gone, or one in a window that records nothing, times no key", () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(TimedBox, { name: PANEL_SPAN.KEYSTROKE_COMMAND_PALETTE })));
  const gone = document.querySelector("p");
  assert.ok(gone);
  act(() => root.unmount());
  roots.splice(0);
  keyPressed(gone, {
    startTime: 1_000,
    processingStart: 1_010,
    processingEnd: 1_020,
    duration: 40,
  });

  uninstall();
  const untraced = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(untraced);
  act(() => untraced.render(createElement(TimedBox, { name: PANEL_SPAN.KEYSTROKE_COMPOSER })));
  uninstall = installPanelSpanRecorder((span) => spans.push(span));
  const unwatched = document.querySelector("p");
  assert.ok(unwatched);
  keyPressed(unwatched, {
    startTime: 3_000,
    processingStart: 3_010,
    processingEnd: 3_020,
    duration: 40,
  });

  assert.deepEqual(recorded(), []);
});

/** The Inbox's two press spans, drawn over the rows the page holds and the thread it shows. */
function InboxTimed({
  rows,
  shown,
  held,
  pressed,
}: {
  rows: number;
  shown: string | undefined;
  held: boolean;
  pressed: string | undefined;
}): null {
  useInboxOpenSpan(rows);
  const timeOpen = useInboxItemOpenSpan(shown, held);
  // A press is made once, as the render that carries it commits.
  useEffect(() => {
    if (pressed !== undefined) timeOpen(pressed);
  }, [pressed, timeOpen]);

  return null;
}

test("the Inbox is timed from its opening to its first rows drawn, and a row chosen to its thread drawn, the one already shown never", () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const draw = (props: Parameters<typeof InboxTimed>[0]) =>
    act(() => root.render(createElement(InboxTimed, props)));

  beginPanelSpan(PANEL_SPAN.INBOX_OPEN);
  draw({ rows: 0, shown: undefined, held: false, pressed: undefined });
  vi.setSystemTime(5_000_250);
  draw({ rows: 7, shown: undefined, held: false, pressed: undefined });
  draw({ rows: 8, shown: undefined, held: false, pressed: undefined });

  vi.setSystemTime(5_001_000);
  draw({ rows: 8, shown: undefined, held: false, pressed: "a" });
  vi.setSystemTime(5_001_040);
  draw({ rows: 8, shown: "a", held: true, pressed: "a" });
  draw({ rows: 8, shown: "a", held: true, pressed: undefined });
  draw({ rows: 8, shown: "a", held: true, pressed: "a" });
  draw({ rows: 8, shown: "a", held: true, pressed: undefined });

  assert.deepEqual(recorded(), [
    {
      name: PANEL_SPAN.INBOX_OPEN,
      startedAt: 5_000_000,
      waited: 250,
      measured: { "inbox.item_count": 7 },
    },
    {
      name: PANEL_SPAN.INBOX_ITEM_OPEN,
      startedAt: 5_001_000,
      waited: 40,
      measured: { "inbox.held": 1 },
    },
  ]);
});

test("an Inbox left before it drew a row, or in a window that records nothing, times nothing", () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  beginPanelSpan(PANEL_SPAN.INBOX_OPEN);
  act(() =>
    root.render(
      createElement(InboxTimed, { rows: 0, shown: undefined, held: false, pressed: undefined }),
    ),
  );
  act(() => root.unmount());
  roots.splice(0);
  uninstall();
  beginPanelSpan(PANEL_SPAN.INBOX_OPEN);
  uninstall = installPanelSpanRecorder((span) => spans.push(span));
  const next = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(next);
  act(() =>
    next.render(
      createElement(InboxTimed, { rows: 3, shown: undefined, held: false, pressed: undefined }),
    ),
  );

  assert.deepEqual(recorded(), []);
});

test("a list row pressed is timed to the paint after it, split into its wait, its handlers, and its draw, even where the press took the row away; a press off every row is not", () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(createElement(ListRow, { title: "Invite expiry", onPress: () => undefined })),
  );
  const title = document.body.querySelector("button span");
  assert.ok(title);

  // The press opens another page, which draws the list away before the paint.
  clicked(title, { processingStart: 9, processingEnd: 13, duration: 640 }, () =>
    act(() => root.render(createElement("main"))),
  );
  clicked(document.body, { processingStart: 1, processingEnd: 2, duration: 400 });

  assert.deepEqual(
    recorded().map(({ name, waited, measured }) => ({ name, waited, measured })),
    [
      {
        name: PANEL_SPAN.ROW_PRESS,
        waited: 640,
        measured: {
          "press.input_delay_ms": 9,
          "press.processing_ms": 4,
          "press.presentation_ms": 627,
        },
      },
    ],
  );
});
