import { afterEach, describe, expect, it, vi } from "vitest";
import {
  afterFirstFrame,
  DEFAULT_DOCK_ROOM,
  heldDockRoom,
  resolvedDockRoom,
} from "./glass-dock-model.js";

describe("resolvedDockRoom", () => {
  it("seeds a cold bar kind with the default room height so first open needs no extra pass", () => {
    const kept = new Map<unknown, number>();
    const barKind = Symbol("composer");

    expect(resolvedDockRoom(kept, undefined, barKind, true)).toBe(DEFAULT_DOCK_ROOM);
  });

  it("returns the previously measured room height when warm", () => {
    const barKind = Symbol("composer");
    const kept = new Map<unknown, number>([[barKind, 96]]);

    expect(resolvedDockRoom(kept, undefined, barKind, true)).toBe(96);
  });

  it("ignores a stale measurement from a different bar kind", () => {
    const kept = new Map<unknown, number>();
    const previousKind = Symbol("composer");
    const nextKind = Symbol("mention-bar");

    expect(resolvedDockRoom(kept, { kind: previousKind, room: 120 }, nextKind, true)).toBe(
      DEFAULT_DOCK_ROOM,
    );
    expect(resolvedDockRoom(kept, { kind: nextKind, room: 56 }, nextKind, true)).toBe(56);
  });

  it("returns 0 when no bar is rendered", () => {
    const barKind = Symbol("composer");
    const kept = new Map<unknown, number>([[barKind, 96]]);

    expect(resolvedDockRoom(kept, { kind: barKind, room: 96 }, undefined, false)).toBe(0);
  });
});

describe("heldDockRoom", () => {
  const GAP = 10;
  const bar = Symbol("composer");

  it("holds the room the list is told until the bar is measured, then leaves the bar its own height", () => {
    const kept = new Map<unknown, number>([[bar, 96]]);

    expect(heldDockRoom(kept, undefined, bar, true, GAP) + GAP).toBe(
      resolvedDockRoom(kept, undefined, bar, true),
    );
    expect(heldDockRoom(new Map(), undefined, bar, true, GAP) + GAP).toBe(DEFAULT_DOCK_ROOM);
    expect(heldDockRoom(kept, { kind: bar, room: 60 }, bar, true, GAP)).toBe(0);
  });

  it("holds nothing where no bar is rendered", () => {
    expect(heldDockRoom(new Map(), undefined, undefined, false, GAP)).toBe(0);
  });
});

describe("afterFirstFrame", () => {
  const frames = new Map<number, () => void>();
  let asked = 0;

  function drawFrame(): void {
    const due = [...frames.values()];
    frames.clear();

    for (const run of due) run();
  }

  function stubFrames(): void {
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
      asked += 1;
      frames.set(asked, run);

      return asked;
    });
    vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    frames.clear();
  });

  it("runs once, only after a whole frame has been drawn", () => {
    stubFrames();
    const run = vi.fn();
    afterFirstFrame(run);

    expect(run).not.toHaveBeenCalled();
    drawFrame();
    expect(run).not.toHaveBeenCalled();
    drawFrame();
    drawFrame();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never runs for a screen that left before its second frame", () => {
    stubFrames();
    const run = vi.fn();
    const stop = afterFirstFrame(run);

    drawFrame();
    stop();
    drawFrame();
    expect(run).not.toHaveBeenCalled();
  });
});
