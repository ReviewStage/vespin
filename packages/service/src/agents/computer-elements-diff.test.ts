import { describe, expect, it } from "vitest";
import {
  createElementsSnapshotCache,
  diffElementsTree,
  ELEMENTS_DIFF_HEADER,
  ELEMENTS_DIFF_LIMITS,
} from "./computer-elements-diff.js";

function sampleTree(count: number, overrides: Readonly<Record<number, string>> = {}): string {
  const lines: string[] = [];

  for (let i = 0; i < count; i += 1) {
    lines.push(overrides[i] ?? `  [${i}] AXButton "Action ${i}" value="item-${i}"`);
  }

  return lines.join("\n");
}

describe("computer elements diff", () => {
  it("returns the full tree on first read and an unchanged marker on an identical repeat read", () => {
    const cache = createElementsSnapshotCache();
    const tree = sampleTree(20);

    const first = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: tree,
      nowMs: 1_000,
    });

    expect(first).toEqual({ elements: tree, diff: false });

    const second = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: tree,
      nowMs: 2_000,
    });

    expect(second).toEqual({ elements: ELEMENTS_DIFF_HEADER.UNCHANGED, diff: true });
  });

  it("returns only added, changed, and removed lines when a small change is smaller than the full tree", () => {
    const cache = createElementsSnapshotCache();
    const initial = sampleTree(25);

    cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: initial,
      nowMs: 1_000,
    });

    const updated = `${sampleTree(25, {
      12: '  [12] AXTextField "Search" value="hello" focused settable',
    })}\n  [25] AXStaticText "1 result"`;

    const next = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: updated,
      nowMs: 2_000,
    });

    expect(next.diff).toBe(true);
    expect(next.elements).toBe(
      [
        ELEMENTS_DIFF_HEADER.CHANGED,
        '-   [12] AXButton "Action 12" value="item-12"',
        '+   [12] AXTextField "Search" value="hello" focused settable',
        '+   [25] AXStaticText "1 result"',
      ].join("\n"),
    );

    const removed = sampleTree(25, {
      12: '  [12] AXTextField "Search" value="hello" focused settable',
    });

    const afterRemove = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: removed,
      nowMs: 3_000,
    });

    expect(afterRemove).toEqual({
      elements: [ELEMENTS_DIFF_HEADER.CHANGED, '-   [25] AXStaticText "1 result"'].join("\n"),
      diff: true,
    });
  });

  it("falls back to the full tree when the diff is not meaningfully smaller", () => {
    const cache = createElementsSnapshotCache();
    const initial = sampleTree(20);

    cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: initial,
      nowMs: 1_000,
    });

    const shifted = ['  [0] AXStaticText "Banner"', ...sampleTree(20).split("\n")].join("\n");

    const next = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: shifted,
      nowMs: 2_000,
    });

    expect(next).toEqual({ elements: shifted, diff: false });
    expect(diffElementsTree("", "")).toBeUndefined();
    expect(diffElementsTree("[0] AXWindow", "[0] AXWindow")).toBeUndefined();
  });

  it("returns the full tree on window switch, machine switch, explicit full request, or expiry", () => {
    const cache = createElementsSnapshotCache();
    const tree = sampleTree(20);

    cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Tab A",
      elements: tree,
      nowMs: 1_000,
    });

    const switchedWindow = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Tab B",
      elements: tree,
      nowMs: 2_000,
    });

    expect(switchedWindow).toEqual({ elements: tree, diff: false });

    const switchedMachine = cache.record({
      scope: "agent-1",
      machineId: "mac-2",
      app: "com.apple.Safari",
      windowTitle: "Tab B",
      elements: tree,
      nowMs: 3_000,
    });

    expect(switchedMachine).toEqual({ elements: tree, diff: false });

    const explicitFull = cache.record({
      scope: "agent-1",
      machineId: "mac-2",
      app: "com.apple.Safari",
      windowTitle: "Tab B",
      elements: tree,
      full: true,
      nowMs: 4_000,
    });

    expect(explicitFull).toEqual({ elements: tree, diff: false });

    const afterFull = cache.record({
      scope: "agent-1",
      machineId: "mac-2",
      app: "com.apple.Safari",
      windowTitle: "Tab B",
      elements: tree,
      nowMs: 5_000,
    });

    expect(afterFull).toEqual({ elements: ELEMENTS_DIFF_HEADER.UNCHANGED, diff: true });

    const expired = cache.record({
      scope: "agent-1",
      machineId: "mac-2",
      app: "com.apple.Safari",
      windowTitle: "Tab B",
      elements: tree,
      nowMs: 5_000 + ELEMENTS_DIFF_LIMITS.MAX_AGE_MS + 1,
    });

    expect(expired).toEqual({ elements: tree, diff: false });
  });

  it("isolates snapshots across agents and bounds cached scopes and apps", () => {
    const cache = createElementsSnapshotCache();
    const tree = sampleTree(20);

    cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: tree,
      nowMs: 1_000,
    });

    const otherAgent = cache.record({
      scope: "agent-2",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: tree,
      nowMs: 2_000,
    });

    expect(otherAgent).toEqual({ elements: tree, diff: false });

    for (let i = 0; i <= ELEMENTS_DIFF_LIMITS.MAX_APPS_PER_SCOPE; i += 1) {
      cache.record({
        scope: "agent-1",
        machineId: "mac-1",
        app: `app-${i}`,
        windowTitle: "Main",
        elements: tree,
        nowMs: 3_000 + i,
      });
    }

    const evictedApp = cache.record({
      scope: "agent-1",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: tree,
      nowMs: 4_000,
    });

    expect(evictedApp).toEqual({ elements: tree, diff: false });

    for (let i = 0; i <= ELEMENTS_DIFF_LIMITS.MAX_SCOPES; i += 1) {
      cache.record({
        scope: `scope-${i}`,
        machineId: "mac-1",
        app: "com.apple.Safari",
        windowTitle: "Docs",
        elements: tree,
        nowMs: 5_000 + i,
      });
    }

    const evictedScope = cache.record({
      scope: "agent-2",
      machineId: "mac-1",
      app: "com.apple.Safari",
      windowTitle: "Docs",
      elements: tree,
      nowMs: 6_000,
    });

    expect(evictedScope).toEqual({ elements: tree, diff: false });
  });
});
