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

const simulatorsFor = (paths: readonly string[]) => {
  const run = spawnSync("bash", [SCRIPT, "--simulators"], {
    input: `${paths.join("\n")}\n`,
    encoding: "utf8",
  });

  expect(run.status, run.stderr).toBe(0);

  return run.stdout.trim().split(",");
};

describe("affected-flows.sh --simulators", () => {
  it.each([
    {
      change: "a flow alone",
      paths: ["apps/mobile/maestro/person.yaml"],
      expected: EVERY_DEVICE,
    },
    {
      change: "a flow beside app code",
      paths: ["apps/mobile/maestro/person.yaml", "apps/mobile/src/refusal-place.ts"],
      expected: ALWAYS_ON,
    },
  ])("picks the simulators for $change", ({ paths, expected }) => {
    expect(simulatorsFor(paths)).toEqual(expected);
  });
});
