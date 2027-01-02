import { expect, it } from "vitest";
import {
  type NativePowerState,
  onPowerContextChanged,
  type PowerContext,
  powerTags,
} from "./power-context.js";

function device(now: NativePowerState) {
  const listeners = new Set<(state: NativePowerState) => void>();

  return {
    listeners,
    move: (state: NativePowerState) => {
      for (const listener of listeners) listener(state);
    },
    native: {
      powerState: () => now,
      addListener: (_event: string, listener: (state: NativePowerState) => void) => {
        listeners.add(listener);

        return { remove: () => listeners.delete(listener) };
      },
    },
  };
}

it("tells the state at once, then each change once, until it is stopped", () => {
  const { native, listeners, move } = device({ thermalState: "nominal", lowPowerMode: false });
  const told: PowerContext[] = [];
  const stop = onPowerContextChanged(native, (context) => told.push(context));

  expect(told).toEqual([{ thermal_state: "nominal", low_power_mode: false }]);

  move({ thermalState: "nominal", lowPowerMode: false });
  move({ thermalState: "serious", lowPowerMode: false });
  move({ thermalState: "serious", lowPowerMode: true });
  expect(told.slice(1)).toEqual([
    { thermal_state: "serious", low_power_mode: false },
    { thermal_state: "serious", low_power_mode: true },
  ]);

  stop();
  expect(listeners.size).toBe(0);
});

it.each([
  ["nominal", "nominal"],
  ["fair", "fair"],
  ["serious", "serious"],
  ["critical", "critical"],
  ["Dana's iPhone", null],
])("names the thermal state %s as %s", (thermalState, named) => {
  const told: PowerContext[] = [];
  const { native } = device({ thermalState, lowPowerMode: true });
  onPowerContextChanged(native, (context) => told.push(context));

  expect(told).toEqual([{ thermal_state: named, low_power_mode: true }]);
  expect(told.map(powerTags)).toEqual([{ thermal_state: named, low_power_mode: "true" }]);
});

it("leaves out a thermal state the device does not name", () => {
  const told: PowerContext[] = [];
  onPowerContextChanged(device({ lowPowerMode: false }).native, (context) => told.push(context));

  expect(told).toEqual([{ thermal_state: null, low_power_mode: false }]);
});

it("tells nothing and listens to nothing on an app built without the native read", () => {
  const { native, listeners } = device({ thermalState: "fair", lowPowerMode: true });
  const told: PowerContext[] = [];

  const stop = onPowerContextChanged({ addListener: native.addListener }, (context) =>
    told.push(context),
  );

  stop();
  expect(told).toEqual([]);
  expect(listeners.size).toBe(0);
});
