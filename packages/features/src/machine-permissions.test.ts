import { describe, expect, it } from "vitest";
import { DEVICE_PLATFORM } from "./device-agent-wire.js";
import { MACHINE_COMMAND_MODE } from "./machine-command-wire.js";
import type { MachineLine } from "./machine-live.js";
import { allowedAppsDrawn, machinePermissions } from "./machine-permissions.js";

const CHROME = "com.google.Chrome";
const FIGMA = "com.figma.Desktop";

const MAC: MachineLine = {
  id: "device-1",
  name: "Studio",
  platform: DEVICE_PLATFORM.DARWIN,
  host: true,
  listening: true,
  isDefault: true,
  settings: { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [CHROME, FIGMA] },
};

describe("what a machine lets agents do", () => {
  it("counts computer use as on until it is turned off, which takes the allowed apps with it", () => {
    const settings = { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [CHROME] };

    expect(machinePermissions(MAC)).toMatchObject({
      computerUse: true,
      allowedApps: [CHROME, FIGMA],
    });
    expect(
      machinePermissions({ ...MAC, settings: { ...settings, computerUse: false } }),
    ).toMatchObject({ computerUse: false, allowedApps: [] });
  });

  it("offers a Linux machine terminal commands alone, and nothing before its settings arrive", () => {
    expect(machinePermissions({ ...MAC, platform: DEVICE_PLATFORM.LINUX })).toEqual({
      commandMode: MACHINE_COMMAND_MODE.ASK,
      computerUse: undefined,
      allowedApps: [],
    });

    const { settings: _, ...unread } = MAC;

    expect(machinePermissions(unread)).toBeUndefined();
  });

  it("names an app by its bundle id until its look is read", () => {
    expect(allowedAppsDrawn([CHROME, FIGMA], [{ app: CHROME, name: "Google Chrome" }])).toEqual([
      { bundleId: CHROME, name: "Google Chrome" },
      { bundleId: FIGMA, name: FIGMA },
    ]);
  });
});
