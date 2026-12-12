import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect } from "effect";
import { SANDBOX_PLACEMENT, sandboxRegistry } from "./registry.js";
import { memorySandbox, memorySandboxEntry } from "./testing/index.js";
import { SandboxUnavailable } from "./vocabulary.js";

it.effect("refuses to open a device-only provider for a cloud agent", () =>
  Effect.gen(function* () {
    const registry = sandboxRegistry(
      [memorySandboxEntry(SANDBOX_PROVIDER.HOST, memorySandbox().provider, false)],
      { deploymentDefault: undefined, unextendedCap: Duration.hours(1) },
    );

    const refused = yield* Effect.flip(
      registry.open({
        kind: SANDBOX_PLACEMENT.CLOUD,
        provider: SANDBOX_PROVIDER.HOST,
        organizationId: "organization",
      }),
    );

    assert.instanceOf(refused, SandboxUnavailable);
  }),
);
