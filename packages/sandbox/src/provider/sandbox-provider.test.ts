import { assert, it } from "@effect/vitest";
import { Sandbox as InstaboxSandbox } from "@insforge/instabox-sdk";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { ConfigProvider, Duration, Effect, Schema } from "effect";
import { afterEach, vi } from "vitest";
import { capabilitiesOf } from "../compute-sandbox.js";
import { SANDBOX_PLACEMENT, sandboxRegistry } from "../registry.js";
import { cloudSandboxEntries } from "./sandbox-provider.js";

const InstaboxCreateAsked = Schema.Struct({
  vault: Schema.optional(Schema.Boolean),
  archiveMs: Schema.optional(Schema.Number),
  autoSuspendMs: Schema.optional(Schema.Number),
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.effect.each([
  { plan: "free", autoSuspendMs: undefined },
  { plan: "pro", autoSuspendMs: 600_000 },
])(
  "an Instabox box on the $plan plan is created without the Vault, archived at its lifetime and paused when idle where the plan allows it",
  ({ plan, autoSuspendMs: expectedAutoSuspendMs }) =>
    Effect.gen(function* () {
      const asked: unknown[] = [];

      vi.stubEnv("INSTABOX_API_KEY", "fixture-instabox-key");
      vi.spyOn(InstaboxSandbox, "create").mockImplementation(async (...args: unknown[]) => {
        asked.push(args.at(-1));
        throw new Error("the fixture creates no machine");
      });

      const entries = yield* cloudSandboxEntries.pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ INSTABOX_PLAN: plan }))),
      );

      const registry = yield* sandboxRegistry(entries, {
        deploymentDefault: SANDBOX_PROVIDER.INSTABOX,
        unextendedCap: Duration.hours(1),
      });

      const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);

      yield* Effect.exit(
        sandbox.create({
          label: "agent-sandbox-fixture",
          from: { blank: true },
          tags: {},
          env: {},
        }),
      );

      const { vault, archiveMs, autoSuspendMs } = Schema.decodeUnknownSync(InstaboxCreateAsked)(
        asked[0],
      );

      assert.deepStrictEqual(
        { vault, archiveMs, autoSuspendMs },
        { vault: false, archiveMs: 3_600_000, autoSuspendMs: expectedAutoSuspendMs },
      );
    }),
);

it.effect("declares each provider's capabilities as its ComputeSDK provider reports them", () =>
  Effect.gen(function* () {
    const entries = yield* cloudSandboxEntries;

    for (const entry of entries) {
      const provider = entry.open({
        kind: SANDBOX_PLACEMENT.CLOUD,
        provider: entry.key,
        organizationId: "organization",
      });

      assert.deepEqual(
        entry.capabilities,
        capabilitiesOf(provider, entry.commands.stdin),
        entry.key,
      );
    }
  }),
);
