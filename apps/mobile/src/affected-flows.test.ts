import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");

const SCRIPT = join(APP, "scripts/affected-flows.sh");

const DEVICES: readonly { name: string; paths?: string[]; flows?: string[] }[] = JSON.parse(
  readFileSync(join(APP, "maestro/affected-flows.json"), "utf8"),
).simulators.devices;

const EVERY_DEVICE = DEVICES.map((device) => device.name);

const ALWAYS_ON = DEVICES.flatMap((device) => (device.paths || device.flows ? [] : [device.name]));

const IPAD = "iPad Pro 11-inch (M5)@27.2";
const DUO = "iPhone Duo@27.2";

const simulatorsFor = (paths: readonly string[]) => {
  const run = spawnSync("bash", [SCRIPT, "--simulators"], {
    input: `${paths.join("\n")}\n`,
    encoding: "utf8",
  });

  expect(run.status, run.stderr).toBe(0);

  return run.stdout.trim().split(",");
};

describe("affected-flows.sh --simulators", () => {
  it("lists all three devices for nightly and manual runs", () => {
    expect(EVERY_DEVICE).toEqual([...ALWAYS_ON, DUO, IPAD]);
  });

  it.each([
    {
      change: "a general flow alone",
      paths: ["apps/mobile/maestro/person.yaml"],
      expected: ALWAYS_ON,
    },
    {
      change: "a flow beside app code",
      paths: ["apps/mobile/maestro/person.yaml", "apps/mobile/src/refusal-place.ts"],
      expected: ALWAYS_ON,
    },
    {
      change: "a native input",
      paths: ["apps/mobile/app.config.ts", "apps/mobile/modules/pill-field/ios/OfferList.swift"],
      expected: ALWAYS_ON,
    },
    {
      change: "an iPad-specific screen",
      paths: ["apps/mobile/src/screens/app-sidebar.tsx"],
      expected: [...ALWAYS_ON, IPAD],
    },
    {
      change: "an iPad-specific flow",
      paths: ["apps/mobile/maestro/ipad-sidebar.yaml"],
      expected: [...ALWAYS_ON, IPAD],
    },
    {
      change: "a Duo-specific path",
      paths: ["packages/ui-native/src/use-side-rail.ts"],
      expected: [...ALWAYS_ON, DUO],
    },
    {
      change: "window size class logic",
      paths: ["packages/ui-native/src/window-size-class.ts"],
      expected: EVERY_DEVICE,
    },
  ])("picks the simulators for $change", ({ paths, expected }) => {
    expect(simulatorsFor(paths)).toEqual(expected);
  });
});

describe("affected-flows.sh", () => {
  it("runs the notification flow for a subflow only its rounds use", () => {
    const run = spawnSync("bash", [SCRIPT], {
      input: "apps/mobile/maestro/subflows/notification-center.yaml\n",
      encoding: "utf8",
    });

    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim().split(",")).toEqual(["notification"]);
  });
});
