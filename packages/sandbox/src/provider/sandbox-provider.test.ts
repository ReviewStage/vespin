import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { capabilitiesOf } from "../compute-sandbox.js";
import { SANDBOX_PLACEMENT } from "../registry.js";
import { cloudSandboxEntries } from "./sandbox-provider.js";

it.effect("declares each provider's capabilities as its ComputeSDK provider reports them", () =>
  Effect.gen(function* () {
    const entries = yield* cloudSandboxEntries;

    for (const entry of entries) {
      const provider = entry.open({
        kind: SANDBOX_PLACEMENT.CLOUD,
        provider: entry.key,
        organizationId: "organization",
      });

      assert.deepEqual(entry.capabilities, capabilitiesOf(provider), entry.key);
    }
  }),
);
