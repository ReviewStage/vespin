import { recordingTelemetry } from "@repo/host/testing/recording-telemetry";
import { foregroundClockOver } from "@repo/runtime/effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NavigatorState } from "./menu-commands/window-back.js";
import { watchMountedScreens } from "./mounted-screens.js";

const MINUTE = 60_000;

const AGENT = { name: "agents/[id]/index", params: { id: "agent-1" } };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

function rootWith(agents: number, sheets: readonly { readonly name: string }[] = []) {
  const stacks: NavigatorState = {
    index: 0,
    routes: [
      {
        name: "(agents)",
        state: {
          routes: [{ name: "agents/index" }, ...Array.from({ length: agents }, () => AGENT)],
        },
      },
      { name: "(tasks)", state: { routes: [{ name: "tasks/index" }] } },
      { name: "(search)" },
    ],
  };

  const app: NavigatorState = {
    index: sheets.length,
    routes: [{ name: "(tabs)", state: stacks }, ...sheets],
  };

  return { routes: [{ name: "__root", state: { routes: [{ name: "(app)", state: app }] } }] };
}

function watched(first: NavigatorState | undefined) {
  const clock = foregroundClockOver(() => performance.now(), true);
  const telemetry = recordingTelemetry();
  const kept: number[] = [];
  const listeners = new Set<() => void>();
  let root = first;

  const stop = watchMountedScreens({
    clock,
    root: () => root,
    onMoved: (listener) => {
      listeners.add(listener);

      return () => void listeners.delete(listener);
    },
    keep: (screens) => kept.push(screens),
    metrics: telemetry.sink,
  });

  const move = (to: NavigatorState) => {
    root = to;

    for (const listener of listeners) listener();
  };

  return { clock, kept, metrics: telemetry.metrics, move, stop };
}

const measured = (value: number) => ({ name: "app.mounted_screens", value, attributes: {} });

it("counts every tab's screens at once and every five minutes in front, by number alone", () => {
  const { clock, metrics, move, stop } = watched(rootWith(0));

  vi.advanceTimersByTime(0);
  expect(metrics).toEqual([measured(2)]);

  move(rootWith(3));
  vi.advanceTimersByTime(4 * MINUTE);
  expect(metrics).toHaveLength(1);

  clock.away();
  vi.advanceTimersByTime(30 * MINUTE);
  expect(metrics).toHaveLength(1);

  clock.back();
  vi.advanceTimersByTime(MINUTE);
  expect(metrics).toEqual([measured(2), measured(5)]);

  stop();
  vi.advanceTimersByTime(10 * MINUTE);
  expect(metrics).toHaveLength(2);
});

it("keeps the count only when it changes, a sheet over the tabs aside, and clears it as it stops", () => {
  const { kept, move, stop } = watched(rootWith(0));

  vi.advanceTimersByTime(0);
  move(rootWith(1));
  move(rootWith(1, [{ name: "settings" }]));
  move(rootWith(0));
  expect(kept).toEqual([2, 3, 2]);

  stop();
  move(rootWith(4));
  expect(kept).toEqual([2, 3, 2, 0]);
});

it("counts nothing while no tab stands", () => {
  const { kept, metrics, stop } = watched(undefined);

  vi.advanceTimersByTime(5 * MINUTE);
  stop();
  expect([kept, metrics]).toEqual([[], []]);
});
