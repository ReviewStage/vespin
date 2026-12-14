import { describe, expect, it } from "vitest";
import { DEFAULT_DOCK_ROOM, resolvedDockRoom } from "./glass-dock-model.js";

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

  it("immediately reserves default room when a dock transitions from no bar to a visible bar", () => {
    const kept = new Map<unknown, number>();
    const barKind = Symbol("mention-bar");

    expect(resolvedDockRoom(kept, undefined, undefined, false)).toBe(0);
    expect(resolvedDockRoom(kept, undefined, barKind, true)).toBe(DEFAULT_DOCK_ROOM);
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
