import { describe, expect, it, vi } from "vitest";
import {
  createShakeUndoRegistry,
  SHAKE_UNDO_ACTION,
  type ShakeUndoAction,
  type ShakeUndoBridge,
} from "./shake-undo-model.js";

function fakeBridge() {
  const registered: Array<{ readonly id: string; readonly actionName: ShakeUndoAction }> = [];
  const withdrawn: string[] = [];
  let clears = 0;

  const bridge: ShakeUndoBridge = {
    register: (id, actionName) => {
      registered.push({ id, actionName });
    },
    withdraw: (id) => {
      withdrawn.push(id);
    },
    clear: () => {
      clears += 1;
    },
  };

  return { bridge, registered, withdrawn, clears: () => clears };
}

describe("createShakeUndoRegistry", () => {
  it("registers an undoable action with the bridge and runs it once on perform", () => {
    const { bridge, registered } = fakeBridge();
    const registry = createShakeUndoRegistry(bridge);
    const undo = vi.fn();

    registry.register(SHAKE_UNDO_ACTION.RESOLVE, undo);

    expect(registered).toEqual([{ id: "1", actionName: SHAKE_UNDO_ACTION.RESOLVE }]);
    expect(registry.size()).toBe(1);

    expect(registry.perform("1")).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(registry.size()).toBe(0);

    expect(registry.perform("1")).toBe(false);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("withdraws a registered action before it runs and ignores duplicate withdrawals", () => {
    const { bridge, withdrawn } = fakeBridge();
    const registry = createShakeUndoRegistry(bridge);
    const undo = vi.fn();

    const withdraw = registry.register(SHAKE_UNDO_ACTION.DELETE_SECTION, undo);
    withdraw();
    withdraw();

    expect(withdrawn).toEqual(["1"]);
    expect(registry.perform("1")).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it("evicts the oldest entry when exceeding the 20-entry cap", () => {
    const { bridge, withdrawn } = fakeBridge();
    const registry = createShakeUndoRegistry(bridge);
    const firstUndo = vi.fn();

    registry.register(SHAKE_UNDO_ACTION.RESOLVE, firstUndo);

    for (let index = 0; index < 20; index += 1) {
      registry.register(SHAKE_UNDO_ACTION.RESOLVE, vi.fn());
    }

    expect(registry.size()).toBe(20);
    expect(withdrawn).toEqual(["1"]);
    expect(registry.perform("1")).toBe(false);
    expect(firstUndo).not.toHaveBeenCalled();
  });

  it("clears all pending undo handlers and notifies the bridge", () => {
    const { bridge, clears } = fakeBridge();
    const registry = createShakeUndoRegistry(bridge);
    const undo = vi.fn();

    registry.register(SHAKE_UNDO_ACTION.CLOSE_PULL_REQUEST, undo);
    registry.clear();

    expect(clears()).toBe(1);
    expect(registry.size()).toBe(0);
    expect(registry.perform("1")).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });
});
