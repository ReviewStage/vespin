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
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const instaboxCreateAsked = (unextendedCap: Duration.Duration) =>
  Effect.gen(function* () {
    const asked: unknown[] = [];

    vi.stubEnv("INSTABOX_API_KEY", "fixture-instabox-key");
    vi.spyOn(InstaboxSandbox, "create").mockImplementation(async (...args: unknown[]) => {
      asked.push(args.at(-1));
      throw new Error("the fixture creates no machine");
    });

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap,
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

    return Schema.decodeUnknownSync(InstaboxCreateAsked)(asked[0]);
  });

it.effect("an Instabox box is created without the Vault and archived at its lifetime", () =>
  Effect.gen(function* () {
    const { vault, archiveMs } = yield* instaboxCreateAsked(Duration.hours(1));

    assert.deepStrictEqual({ vault, archiveMs }, { vault: false, archiveMs: 3_600_000 });
  }),
);

it.effect("an Instabox box's archive stays within the 60 s to 24 h Instabox accepts", () =>
  Effect.gen(function* () {
    const longest = yield* instaboxCreateAsked(
      Duration.sum(Duration.hours(24), Duration.minutes(20)),
    );

    const shortest = yield* instaboxCreateAsked(Duration.seconds(30));

    assert.deepStrictEqual([longest.archiveMs, shortest.archiveMs], [86_400_000, 60_000]);
  }),
);
