import type { ComputerApp, ComputerApps } from "@repo/features/agent-parts";
import { describe, expect, it } from "vitest";
import { keptComputerApps } from "./chip-mark-model.js";

function appsWith(app: ComputerApp): ComputerApps {
  return {
    byCall: new Map([["call-1", app]]),
    bySpelling: new Map([["safari", app]]),
    byMachine: new Map(),
  };
}

const SAFARI: ComputerApp = {
  id: "call-1",
  name: "Safari",
  bundleId: "com.apple.Safari",
  icon: undefined,
  window: undefined,
  machine: undefined,
};

describe("keptComputerApps", () => {
  it("keeps the apps it held when a delivery reads the same apps", () => {
    const held = appsWith(SAFARI);

    expect(keptComputerApps(held, appsWith({ ...SAFARI }))).toBe(held);
  });

  it("takes the new apps once an app's icon lands", () => {
    const built = appsWith({ ...SAFARI, icon: "icon-1" });

    expect(keptComputerApps(appsWith(SAFARI), built)).toBe(built);
  });
});
