import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Sailbox } from "@sailresearch/sdk";
import { Duration, Effect } from "effect";
import { afterEach, vi } from "vitest";
import { sandboxRegistry } from "../registry.js";
import { cloudSandboxEntries } from "./sandbox-provider.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.effect.each([
  {
    deployment: "a capped",
    cap: { lifetime: Duration.hours(5), snapshotExpiry: Duration.days(7) },
    seconds: 18_000,
  },
  { deployment: "an uncapped", cap: undefined, seconds: 86_400 },
])("$deployment deployment's Sailbox is created with its lifetime", ({ cap, seconds }) =>
  Effect.gen(function* () {
    const asked: (number | undefined)[] = [];

    vi.stubEnv("SAIL_API_KEY", "fixture-sail-key");
    vi.spyOn(Sailbox, "fromCheckpoint").mockImplementation(async (options) => {
      asked.push(options.maxLifetimeSeconds);
      throw new Error("the fixture creates no Sailbox");
    });

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.SAIL,
      unextendedCap: Duration.days(1),
      cap,
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.SAIL);

    yield* Effect.exit(
      sandbox.create({
        label: "agent-sandbox-fixture",
        from: { snapshotId: "sbcp_fixture" },
        tags: {},
        env: {},
      }),
    );

    assert.deepStrictEqual(asked, [seconds]);
  }),
);
