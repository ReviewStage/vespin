import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { Effect } from "effect";
import { afterEach, expect, vi } from "vitest";
import { posthogConfigured, posthogServing } from "../../testing/posthog-flags.js";
import { durableAfterTurnOn } from "./rollout-gate.js";

const turnMac = posthogServing(FEATURE_FLAG.DURABLE_AFTER_TURN_MAC);

afterEach(() => vi.unstubAllGlobals());

const onMac = {
  machine: AGENT_MACHINE.DEVICE,
  deviceId: "mac-1",
  userId: "user-1",
  organizationId: "workspace-1",
};

it.live(
  "after-turn work is durable only for the workspace and the machine its flag is on for",
  () =>
    Effect.gen(function* () {
      turnMac(onMac.organizationId, true);

      const read = {
        mac: yield* durableAfterTurnOn(onMac),
        cloud: yield* durableAfterTurnOn({ ...onMac, machine: AGENT_MACHINE.VERCEL }),
        otherWorkspace: yield* durableAfterTurnOn({ ...onMac, organizationId: "workspace-2" }),
      };

      expect(read).toEqual({ mac: true, cloud: false, otherWorkspace: false });
    }).pipe(Effect.provide(posthogConfigured)),
);
