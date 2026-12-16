import { expect, it } from "vitest";
import { failedHostStart } from "./host-start-failure.js";

function appStates() {
  const listeners = new Set<(active: boolean) => void>();

  return {
    onAppActiveChanged: (listener: (active: boolean) => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    move: (active: boolean) => {
      for (const listener of [...listeners]) listener(active);
    },
  };
}

it("holds a start that failed away from the front and retries it once the app is active", () => {
  const states = appStates();
  const steps: string[] = [];

  failedHostStart({
    front: false,
    onAppActiveChanged: states.onAppActiveChanged,
    shown: () => steps.push("shown"),
    retried: () => steps.push("retried"),
  });
  states.move(false);
  states.move(true);
  states.move(true);

  expect(steps).toEqual(["retried"]);
});

it("shows a start that failed in front at once", () => {
  const states = appStates();
  const steps: string[] = [];

  failedHostStart({
    front: true,
    onAppActiveChanged: states.onAppActiveChanged,
    shown: () => steps.push("shown"),
    retried: () => steps.push("retried"),
  });
  states.move(true);

  expect(steps).toEqual(["shown"]);
});
