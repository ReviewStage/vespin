import type { AppStateStatus } from "react-native";
import { expect, it } from "vitest";
import { type AppStates, appActiveOver } from "./app-active.js";

function heardOver(first: AppStateStatus, moves: readonly AppStateStatus[]): readonly boolean[] {
  const listeners = new Set<(state: AppStateStatus) => void>();
  const heard: boolean[] = [];

  const states: AppStates = {
    currentState: first,
    addEventListener: (_event, listener) => {
      listeners.add(listener);

      return { remove: () => listeners.delete(listener) };
    },
  };

  appActiveOver(states)((active) => heard.push(active));

  for (const state of moves) for (const listener of listeners) listener(state);

  return heard;
}

it("hears the app leave for the background and come back, never an alert or a sheet over it", () => {
  expect(heardOver("active", ["inactive", "active", "inactive", "active"])).toEqual([true]);
  expect(heardOver("active", ["inactive", "background", "inactive", "active"])).toEqual([
    true,
    false,
    true,
  ]);
  expect(heardOver("background", ["inactive", "active"])).toEqual([false, true]);
});
