import { describe, expect, it } from "vitest";
import { MARK_SIZE } from "./tokens/space.js";
import {
  BREATH,
  BREATH_CELLS,
  breathInk,
  breathStep,
  sharedBreath,
} from "./working-breath-model.js";

describe("the working mark's breath", () => {
  it("runs from its rest ink to full ink and back", () => {
    expect(breathInk(0, 0, 0)).toBeCloseTo(BREATH.REST_INK);
    expect(breathInk(BREATH.FRAMES / 2, 0, 0)).toBeCloseTo(1);
    expect(breathInk(BREATH.FRAMES, 0, 0)).toBeCloseTo(BREATH.REST_INK);
  });

  it("reaches each cell later the further it stands from the top corner", () => {
    expect(breathInk(BREATH.FRAMES / 2 + 4 * BREATH.LAG, 2, 2)).toBeCloseTo(1);
  });

  it("ends every cell's loop on the ink it started with", () => {
    for (const { inks } of BREATH_CELLS) expect(inks.at(-1)).toBeCloseTo(inks[0] ?? 0);
  });

  it("centers its cells in the mark", () => {
    const first = BREATH_CELLS[0];
    const last = BREATH_CELLS.at(-1);

    expect(first?.left).toBe(MARK_SIZE.WORKING.SIDE - (last?.left ?? 0) - MARK_SIZE.WORKING.CELL);
    expect(first?.top).toBe(first?.left);
  });

  it("holds each frame rather than gliding between them", () => {
    expect(breathStep(0.99 / BREATH.FRAMES)).toBe(0);
    expect(breathStep(1)).toBe(1);
  });
});

function breathingApp() {
  let active = true;
  const listeners = new Set<() => void>();
  const ran: string[] = [];

  const hold = sharedBreath({
    start: () => ran.push("start"),
    stop: () => ran.push("stop"),
    appActive: () => active,
    onAppChange: (heard) => {
      listeners.add(heard);

      return () => listeners.delete(heard);
    },
  });

  const turn = (now: boolean) => {
    active = now;

    for (const heard of listeners) heard();
  };

  return { hold, ran, listeners, turn };
}

describe("the loop every working mark shares", () => {
  it("runs from the first mark in front to the last", () => {
    const { hold, ran, listeners } = breathingApp();
    const first = hold();
    const second = hold();
    first();
    expect(ran).toEqual(["start"]);

    second();
    expect(ran).toEqual(["start", "stop"]);
    expect(listeners.size).toBe(0);
  });

  it("rests while the app is not active", () => {
    const { hold, ran, turn } = breathingApp();
    const release = hold();
    turn(false);
    expect(ran).toEqual(["start", "stop"]);

    turn(true);
    expect(ran).toEqual(["start", "stop", "start"]);

    turn(false);
    release();
    expect(ran).toEqual(["start", "stop", "start", "stop"]);
  });
});
