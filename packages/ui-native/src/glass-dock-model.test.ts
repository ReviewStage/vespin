import { describe, expect, it } from "vitest";
import { DEFAULT_DOCK_ROOM, initialDockRoom } from "./glass-dock-model.js";

describe("initialDockRoom", () => {
  it("seeds a cold bar kind with the default room height so first open needs no extra pass", () => {
    const kept = new Map<unknown, number>();
    const barKind = Symbol("composer");

    expect(initialDockRoom(kept, barKind, true)).toBe(DEFAULT_DOCK_ROOM);
  });

  it("returns the previously measured room height when warm", () => {
    const barKind = Symbol("composer");
    const kept = new Map<unknown, number>([[barKind, 96]]);

    expect(initialDockRoom(kept, barKind, true)).toBe(96);
  });

  it("returns 0 when no bar is rendered", () => {
    const kept = new Map<unknown, number>([[undefined, 96]]);

    expect(initialDockRoom(kept, undefined, false)).toBe(0);
  });
});
