import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { SandboxUnavailable } from "@repo/sandbox";
import { expect, it } from "vitest";
import { LaunchRefused } from "../machine/agent-machine.js";
import { RUNTIME_REFUSAL } from "../sessions/agent-sessions.js";
import {
  bootFailureOf,
  bootRetriedByItself,
  cloudSandboxUnavailable,
  FIRST_BOOT_ATTEMPT,
  launchRefusalsOf,
  mayTakeAgain,
  namedOutcome,
} from "./runner-failure.js";

it.each([
  [
    "a removed host",
    new SandboxUnavailable({ hostRemoved: true }),
    RUNTIME_REFUSAL.DEVICE_REMOVED,
    BOOT_FAILURE.MAC_AWAY,
  ],
  [
    "an offline host",
    new SandboxUnavailable({ hostOffline: true }),
    RUNTIME_REFUSAL.DEVICE_AWAY,
    BOOT_FAILURE.MAC_AWAY,
  ],
  [
    "a removed device",
    new LaunchRefused({ reason: "host removed", runtimeRefusal: RUNTIME_REFUSAL.DEVICE_REMOVED }),
    RUNTIME_REFUSAL.DEVICE_REMOVED,
    BOOT_FAILURE.MAC_AWAY,
  ],
  [
    "a refused permission mode",
    new LaunchRefused({ reason: "permission mode", runtimeRefusal: RUNTIME_REFUSAL.MODE_REFUSED }),
    RUNTIME_REFUSAL.MODE_REFUSED,
    BOOT_FAILURE.MACHINE_UNAVAILABLE,
  ],
  [
    "a harness missing on a Mac",
    new LaunchRefused({ reason: "no agy", runtimeRefusal: RUNTIME_REFUSAL.HARNESS_MISSING }),
    RUNTIME_REFUSAL.HARNESS_MISSING,
    BOOT_FAILURE.MACHINE_UNAVAILABLE,
  ],
])("%s is a named refusal", (_, failure, runtimeRefusal, bootFailure) => {
  expect(launchRefusalsOf(failure)).toEqual({ runtimeRefusal });
  expect(bootFailureOf(failure)).toBe(bootFailure);
  expect(namedOutcome(failure)).toBe(true);
  expect(cloudSandboxUnavailable(failure)).toBe(false);
});

it("leaves a cloud sandbox outage unnamed", () => {
  const failure = new SandboxUnavailable({ detail: "timed out" });

  expect(launchRefusalsOf(failure)).toEqual({});
  expect(bootFailureOf(failure)).toBe(BOOT_FAILURE.MACHINE_UNAVAILABLE);
  expect(namedOutcome(failure)).toBe(false);
  expect(cloudSandboxUnavailable(failure)).toBe(true);
});

it("never retries or boots again a sandbox its provider locked, and still reports it", () => {
  const failure = new SandboxUnavailable({ retryable: false, locked: true });
  const bootFailure = bootFailureOf(failure);

  expect(mayTakeAgain(failure)).toBe(false);
  expect(bootFailure).toBe(BOOT_FAILURE.SANDBOX_REFUSED);
  expect(bootRetriedByItself({ attempt: FIRST_BOOT_ATTEMPT, failure: bootFailure })).toBe(false);
  expect(namedOutcome(failure)).toBe(false);
});
