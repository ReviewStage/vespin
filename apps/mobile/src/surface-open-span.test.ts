import {
  placeholderShown,
  SURFACE_FAMILY,
  SURFACE_KIND,
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_SOURCE,
  type SurfaceKind,
  type SurfaceOpenAttributes,
} from "@repo/features/surface-open";
import { SYNC_FAMILY, type SyncSwitch } from "@repo/features/sync-families";
import { QueryClient } from "@tanstack/react-query";
import { Activity, act, createElement } from "react";
import { AppState } from "react-native";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appState } from "./host/use-app-state.js";
import { noteOpen, notePick } from "./row-picks.js";
import {
  SURFACE_OPEN_STATUS,
  type SurfaceOpenMark,
  type SurfaceOpenStatus,
  type SurfaceOpenTiming,
  useSurfaceOpenSpan,
} from "./surface-open-span.js";
import { keepTapEnd } from "./taps.js";
import { taskOpenTiming } from "./tasks/task-open.js";
import { testAppState, underHost } from "./testing/host-data.js";

const HELD = { heldSome: true, heldNewest: true } as const;

const UNHELD = { heldSome: false, heldNewest: false } as const;

const DRAW = { newest: true, rows: 3 } as const;

type Timing = Pick<SurfaceOpenTiming, "of" | "held" | "timed" | "draw">;

interface Shown extends Omit<Timing, "timed"> {
  readonly kind: SurfaceKind;
}

let startsAt = 0;

beforeEach(() => {
  startsAt += 60_000;
  vi.useFakeTimers({
    toFake: ["performance", "Date", "setTimeout", "clearTimeout"],
    now: 1_000_000,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
    frame(performance.now());

    return 0;
  });
  vi.advanceTimersByTime(startsAt);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function screenOn(client = new QueryClient()) {
  const marks = new Map<number, SurfaceOpenMark>();
  const spans: SurfaceOpenAttributes[] = [];
  const ends: { readonly status: SurfaceOpenStatus; readonly ms: number }[] = [];
  const pushes = new Set<() => void>();
  const blurs = new Set<() => void>();
  let drawn: () => void = () => {};
  let focused = true;
  let visible = true;
  let latest: Timing | undefined;

  const listenPush = (heard: () => void) => {
    pushes.add(heard);

    return () => pushes.delete(heard);
  };

  const listenBlur = (heard: () => void) => {
    blurs.add(heard);

    return () => blurs.delete(heard);
  };

  function Surface(timing: Timing) {
    drawn = useSurfaceOpenSpan({
      ...timing,
      focused,
      listenPush,
      listenBlur,
      record: (startedAt, endedAt, attributes, status) => {
        spans.push(attributes);
        ends.push({ status, ms: endedAt - startedAt });
      },
      mark: (serial, mark) => marks.set(serial, mark),
    });

    return null;
  }

  const element = (timing: Timing) =>
    underHost(
      client,
      createElement(Activity, {
        mode: visible ? "visible" : "hidden",
        children: createElement(Surface, timing),
      }),
    );

  let root: ReturnType<typeof create> | undefined;

  const time = (timing: Timing) =>
    act(async () => {
      latest = timing;

      if (root === undefined) root = create(element(timing));
      else root.update(element(timing));
    });

  return {
    time,
    tab: async (shown: { readonly focused: boolean; readonly visible: boolean }) => {
      ({ focused, visible } = shown);

      if (latest !== undefined) await time(latest);
    },
    show: ({ kind, ...shown }: Shown) =>
      time({
        ...shown,
        timed: { family: SURFACE_FAMILY.TRANSCRIPTS, kind, sync: SYNC_FAMILY.TRANSCRIPTS.switch },
      }),
    push: () =>
      act(async () => {
        for (const heard of pushes) heard();
      }),
    blur: () =>
      act(async () => {
        for (const heard of blurs) heard();
      }),
    draws: () => act(async () => drawn()),
    leave: () => act(async () => root?.unmount()),
    marks: () => [...marks.values()],
    spans,
    ends,
  };
}

it.each<{ readonly applied: readonly SyncSwitch[]; readonly switched: boolean }>([
  { applied: [SYNC_FAMILY.TRANSCRIPTS.switch], switched: true },
  { applied: [SYNC_FAMILY.TASKS.switch], switched: false },
])(
  "an open records whether the host had applied its surface's own sync switch when it drew (applied: $applied)",
  async ({ applied, switched }) => {
    const client = new QueryClient();

    const applies = (syncApplied: readonly SyncSwitch[]) =>
      appState.write(testAppState({ syncApplied }));

    applies([]);
    const screen = screenOn(client);
    const shown = { of: "agent-1", kind: SURFACE_KIND.TRANSCRIPT, held: HELD };
    await screen.show({ ...shown, draw: undefined });
    await screen.draws();

    await act(async () => {
      applies(applied);
    });

    await screen.show({ ...shown, draw: DRAW });
    await screen.leave();

    expect(screen.spans.map((open) => open[SURFACE_OPEN_ATTRIBUTE.SWITCH])).toEqual([switched]);
  },
);

it("pairs a tap with its push and its first content, and tells a cold open from a warm one", async () => {
  const kind = SURFACE_KIND.CHAT;

  const open = async (of: string) => {
    const screen = screenOn();
    notePick();
    vi.advanceTimersByTime(10);
    await screen.show({ of, kind, held: HELD, draw: DRAW });
    vi.advanceTimersByTime(20);
    await screen.push();
    vi.advanceTimersByTime(40);
    await screen.draws();
    await screen.leave();

    return screen;
  };

  const first = await open("a");
  const second = await open("b");
  const again = await open("a");

  expect(first.marks()).toEqual([
    {
      kind,
      source: SURFACE_SOURCE.LOCAL,
      cold: true,
      visited: false,
      push_ms: 30,
      content_ms: 70,
      rows: 3,
      placeholder: SURFACE_PLACEHOLDER.NONE,
    },
  ]);
  expect(first.spans[0]).toMatchObject({
    [SURFACE_OPEN_ATTRIBUTE.PUSH_MS]: 30,
    [SURFACE_OPEN_ATTRIBUTE.CONTENT_MS]: 70,
  });
  expect([...second.marks(), ...again.marks()]).toMatchObject([
    { cold: false, visited: false },
    { cold: false, visited: true },
  ]);
});

it("times content at the first real rows, never at the spinner or the empty screen before them", async () => {
  const kind = SURFACE_KIND.THREAD;
  const screen = screenOn();
  notePick();
  await screen.show({ of: "a", kind, held: UNHELD, draw: { newest: false, rows: 0 } });
  const spinnerGone = placeholderShown([kind], SURFACE_PLACEHOLDER.SPINNER);
  await screen.push();
  await screen.draws();
  vi.advanceTimersByTime(300);

  expect(screen.marks()).toMatchObject([{ push_ms: 0, content_ms: undefined }]);

  spinnerGone();
  await screen.show({ of: "a", kind, held: UNHELD, draw: { newest: false, rows: 2 } });

  expect(screen.marks()).toMatchObject([
    {
      source: SURFACE_SOURCE.NETWORK,
      content_ms: 300,
      rows: 2,
      placeholder: SURFACE_PLACEHOLDER.SPINNER,
    },
  ]);
  expect(screen.spans).toEqual([]);
});

it("never counts content as painted before the push that shows it", async () => {
  const screen = screenOn();
  notePick();
  await screen.show({ of: "a", kind: SURFACE_KIND.TASK, held: HELD, draw: DRAW });
  await screen.draws();
  vi.advanceTimersByTime(25);
  await screen.push();

  expect(screen.marks()).toMatchObject([{ push_ms: 25, content_ms: 25 }]);
  expect(screen.spans).toMatchObject([
    { [SURFACE_OPEN_ATTRIBUTE.PUSH_MS]: 25, [SURFACE_OPEN_ATTRIBUTE.CONTENT_MS]: 25 },
  ]);
  expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.OK, ms: 0 }]);
});

it.each(["blur", "leave", "cap"] as const)(
  "times an open that no push showed from the commit it stood at, once it ends by %s",
  async (way) => {
    const screen = screenOn();
    notePick();
    vi.advanceTimersByTime(10);
    await screen.show({ of: "a", kind: SURFACE_KIND.THREAD, held: HELD, draw: DRAW });
    vi.advanceTimersByTime(40);
    await screen.draws();

    expect(screen.spans).toEqual([]);

    vi.advanceTimersByTime(way === "cap" ? 30_000 : 5_000);

    if (way !== "cap") await screen[way]();
    await screen.push();
    await screen.leave();

    expect(screen.spans).toMatchObject([
      { [SURFACE_OPEN_ATTRIBUTE.PUSH_MS]: 10, [SURFACE_OPEN_ATTRIBUTE.CONTENT_MS]: 50 },
    ]);
    expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.OK, ms: 50 }]);
  },
);

it.each([
  { touch: "just before it", age: 30, led: true },
  { touch: "over a second before it", age: 1_001, led: false },
])("starts an open no row pick led at a touch only $touch", async ({ age, led }) => {
  const touchedAt = performance.now();
  vi.advanceTimersByTime(age);
  const screen = screenOn();
  await screen.show({ of: "a", kind: SURFACE_KIND.TASK, held: HELD, draw: DRAW });
  await screen.draws();
  keepTapEnd(touchedAt);
  vi.advanceTimersByTime(20);
  await screen.push();

  expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.OK, ms: led ? age : 0 }]);
  expect(screen.spans[0]?.[SURFACE_OPEN_ATTRIBUTE.PUSH_MS]).toBe(led ? age + 20 : undefined);
  expect(screen.spans[0]?.[SURFACE_OPEN_ATTRIBUTE.CONTENT_MS]).toBe(led ? age + 20 : undefined);
});

it.each([
  { stale: "an earlier open took it", age: 100, taken: true },
  { stale: "it is over ten seconds old", age: 10_001, taken: false },
])("times no open from a stale tap: $stale", async ({ age, taken }) => {
  const shown = { of: "a", kind: SURFACE_KIND.PERSON, held: HELD, draw: DRAW };
  notePick();

  if (taken) await screenOn().show(shown);
  vi.advanceTimersByTime(age);
  const screen = screenOn();
  await screen.show({ ...shown, of: "b" });
  await screen.push();
  await screen.draws();

  expect(screen.marks()).toEqual([]);
  expect(screen.spans).toHaveLength(1);
  expect(screen.spans[0]).not.toHaveProperty([SURFACE_OPEN_ATTRIBUTE.CONTENT_MS]);
});

it("marks no content for an open left before it drew", async () => {
  const screen = screenOn();
  notePick();
  await screen.show({ of: "a", kind: SURFACE_KIND.PAGE, held: UNHELD, draw: undefined });
  await screen.push();
  await screen.leave();
  await screen.draws();

  expect(screen.marks()).toMatchObject([{ push_ms: 0, content_ms: undefined }]);
  expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.CANCELED, ms: 0 }]);
});

it.each(["blur", "leave", "background"] as const)(
  "ends an open as canceled once, when it is interrupted by %s before its newest draw",
  async (way) => {
    const heard = new Set<Parameters<typeof AppState.addEventListener>[1]>();

    const listening = vi.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
      heard.add(listener);

      return { remove: () => heard.delete(listener) };
    });

    const screen = screenOn();
    const shown = { of: "a", kind: SURFACE_KIND.THREAD, held: UNHELD };
    await screen.show({ ...shown, draw: { newest: false, rows: 0 } });
    await screen.draws();
    vi.advanceTimersByTime(400);

    if (way === "background") {
      await act(async () => {
        for (const listener of heard) listener("background");
      });
    } else await screen[way]();

    vi.advanceTimersByTime(20 * 60_000);

    if (way !== "leave") await screen.show({ ...shown, draw: DRAW });
    await screen.leave();

    expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.CANCELED, ms: 400 }]);
    expect(heard.size).toBe(0);
    listening.mockRestore();
  },
);

it("drops the frame an open was waiting on when its screen blurs before it", async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  const screen = screenOn();
  const shown = { of: "a", kind: SURFACE_KIND.THREAD, held: UNHELD };
  await screen.show({ ...shown, draw: { newest: false, rows: 0 } });
  await screen.draws();
  vi.advanceTimersByTime(400);
  await screen.show({ ...shown, draw: DRAW });
  await screen.blur();
  vi.advanceTimersByTime(20 * 60_000);

  for (const frame of frames) frame(performance.now());

  expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.CANCELED, ms: 400 }]);
});

it("marks no content from a frame that lands after its open was interrupted", async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  const screen = screenOn();
  const shown = { of: "a", kind: SURFACE_KIND.THREAD, held: UNHELD };
  notePick();
  await screen.show({ ...shown, draw: { newest: false, rows: 0 } });
  await screen.push();
  await screen.draws();
  await screen.show({ ...shown, draw: { newest: false, rows: 2 } });
  await screen.blur();

  expect(frames).toHaveLength(1);

  for (const frame of frames) frame(performance.now());

  expect(screen.marks()).toMatchObject([{ content_ms: undefined, rows: undefined }]);
});

it("times no open for a screen prepared in a hidden tab, even once the tab is shown", async () => {
  const shown = { of: "a", kind: SURFACE_KIND.THREAD, held: UNHELD };
  const screen = screenOn();
  await screen.tab({ focused: false, visible: true });
  await screen.show({ ...shown, draw: { newest: false, rows: 0 } });
  await screen.draws();
  vi.advanceTimersByTime(60_000);
  await screen.tab({ focused: false, visible: false });
  await screen.tab({ focused: true, visible: true });
  vi.advanceTimersByTime(60_000);
  await screen.show({ ...shown, draw: DRAW });

  expect(screen.ends).toEqual([]);

  await screen.show({ ...shown, of: "b", draw: DRAW });
  await screen.draws();
  await screen.leave();

  expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.OK, ms: 0 }]);
});

it.each([
  { draw: DRAW, status: SURFACE_OPEN_STATUS.OK },
  { draw: { newest: false, rows: 0 }, status: SURFACE_OPEN_STATUS.CANCELED },
])(
  "times an open once when its tab is hidden and shown again ($status)",
  async ({ draw, status }) => {
    const screen = screenOn();
    await screen.show({ of: "a", kind: SURFACE_KIND.THREAD, held: UNHELD, draw });
    await screen.draws();
    await screen.tab({ focused: false, visible: false });
    vi.advanceTimersByTime(60_000);
    await screen.tab({ focused: true, visible: true });
    await screen.draws();
    vi.advanceTimersByTime(60_000);
    await screen.leave();

    expect(screen.ends).toEqual([{ status, ms: 0 }]);
  },
);

it("reports no rows for an open interrupted before they drew", async () => {
  const screen = screenOn();
  await screen.show({ of: "a", kind: SURFACE_KIND.THREAD, held: HELD, draw: DRAW });
  await screen.blur();

  expect(screen.spans).toMatchObject([{ [SURFACE_OPEN_ATTRIBUTE.ROWS]: 0 }]);
});

it("ends an open that never draws its newest at the cap, as deadline exceeded", async () => {
  const screen = screenOn();
  const shown = { of: "a", kind: SURFACE_KIND.THREAD, held: UNHELD };
  await screen.show({ ...shown, draw: { newest: false, rows: 0 } });
  await screen.draws();
  vi.advanceTimersByTime(60_000);
  await screen.show({ ...shown, draw: DRAW });
  await screen.leave();

  expect(screen.ends).toEqual([{ status: SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED, ms: 30_000 }]);
});

it("never times a row that lands after an open ended on an up-to-date empty screen", async () => {
  const shown = { of: "a", kind: SURFACE_KIND.CHAT, held: HELD };
  const screen = screenOn();
  notePick();
  await screen.show({ ...shown, draw: { newest: true, rows: 0 } });
  await screen.draws();
  vi.advanceTimersByTime(5_000);
  await screen.show({ ...shown, draw: { newest: true, rows: 1 } });
  await screen.leave();

  expect(screen.spans).toHaveLength(1);
  expect(screen.marks()).toMatchObject([{ content_ms: undefined }]);
});

it("keeps the tap of a task opened from its number once the number resolves", async () => {
  const route = { routeId: "42", handed: false };
  const screen = screenOn();
  notePick();
  vi.advanceTimersByTime(10);
  await screen.time(taskOpenTiming({ ...route, taskId: undefined, document: undefined }));
  noteOpen(performance.now());
  await screen.push();
  vi.advanceTimersByTime(40);
  await screen.time(taskOpenTiming({ ...route, taskId: "task-1", document: { live: true } }));
  await screen.draws();

  expect(screen.marks()).toMatchObject([
    { kind: SURFACE_KIND.TASK, push_ms: 10, content_ms: 50, rows: 1 },
  ]);
});
