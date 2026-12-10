import { assert, it } from "@effect/vitest";
import { Sandbox as InstaboxSandbox } from "@insforge/instabox-sdk";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect, Schema } from "effect";
import { afterEach, vi } from "vitest";
import { sandboxRegistry } from "../registry.js";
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

it.effect(
  "an Instabox box is created without the Vault, archived at its lifetime and paused when idle",
  () =>
    Effect.gen(function* () {
      const asked: unknown[] = [];

      vi.stubEnv("INSTABOX_API_KEY", "fixture-instabox-key");
      vi.spyOn(InstaboxSandbox, "create").mockImplementation(async (...args: unknown[]) => {
        asked.push(args.at(-1));
        throw new Error("the fixture creates no machine");
      });

      const registry = sandboxRegistry(yield* cloudSandboxEntries, {
        deploymentDefault: undefined,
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
        { vault: false, archiveMs: 3_600_000, autoSuspendMs: 600_000 },
      );
    }),
);
