import { assert, it } from "@effect/vitest";
import { Sandbox as InstaboxSandbox } from "@insforge/instabox-sdk";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import { ConfigProvider, Duration, Effect, Layer, Schema } from "effect";
import { afterEach, vi } from "vitest";
import { SandboxRegistry, sandboxRegistry, sandboxRegistryLayer } from "../registry.js";
import { PUT_AWAY, type PutAway } from "../vocabulary.js";
import { cloudSandboxEntries } from "./cloud-sandbox-entries.js";

const InstaboxCreateAsked = Schema.Struct({
  vault: Schema.optional(Schema.Boolean),
  archiveMs: Schema.optional(Schema.Number),
});

const VercelCreateAsked = Schema.Struct({
  persistent: Schema.optional(Schema.Boolean),
  keepLastSnapshots: Schema.optional(
    Schema.Struct({
      count: Schema.Number,
      expiration: Schema.optional(Schema.Number),
      deleteEvicted: Schema.optional(Schema.Boolean),
    }),
  ),
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const vercelCreateAsked = (putAway?: PutAway) =>
  Effect.gen(function* () {
    const asked: unknown[] = [];

    vi.stubEnv("VERCEL_TOKEN", "fixture-vercel-token");
    vi.stubEnv("VERCEL_TEAM_ID", "team_fixture");
    vi.stubEnv("VERCEL_PROJECT_ID", "prj_fixture");
    vi.spyOn(VercelSandbox, "create").mockImplementation(async (params) => {
      asked.push(params);
      throw new Error("the fixture creates no machine");
    });

    const entries = (yield* cloudSandboxEntries).map((entry) =>
      entry.key === SANDBOX_PROVIDER.VERCEL && putAway !== undefined
        ? { ...entry, putAway }
        : entry,
    );

    const registry = yield* sandboxRegistry(entries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.hours(1),
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.VERCEL);

    yield* Effect.exit(
      sandbox.create({
        label: "agent-sandbox-fixture",
        from: { blank: true },
        tags: {},
        env: {},
      }),
    );

    return Schema.decodeUnknownSync(VercelCreateAsked)(asked[0]);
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

it.effect(
  "a persistent Vercel box keeps only its latest automatic snapshot and deletes evicted ones",
  () =>
    Effect.gen(function* () {
      const asked = yield* vercelCreateAsked();

      assert.deepStrictEqual(asked, {
        persistent: true,
        keepLastSnapshots: {
          count: 1,
          expiration: Duration.toMillis(Duration.days(8)),
          deleteEvicted: true,
        },
      });
    }),
);

it.effect("a non-persistent Vercel box sets no automatic snapshot retention policy", () =>
  Effect.gen(function* () {
    const asked = yield* vercelCreateAsked(PUT_AWAY.SNAPSHOT);

    assert.deepStrictEqual(asked, {
      persistent: false,
    });
  }),
);

it.effect(
  "defaults the cloud registry to Instabox when INSTABOX_API_KEY is set and falls back to Vercel when unset",
  () =>
    Effect.gen(function* () {
      const registryFor = (env: Record<string, string>) =>
        SandboxRegistry.pipe(
          Effect.provide(
            sandboxRegistryLayer(cloudSandboxEntries, { unextendedCap: Duration.hours(1) }).pipe(
              Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
            ),
          ),
        );

      const configured = yield* registryFor({ INSTABOX_API_KEY: "fixture-instabox-key" });
      const unconfigured = yield* registryFor({});
      const blank = yield* registryFor({ INSTABOX_API_KEY: "   " });

      assert.deepStrictEqual(
        [configured.deploymentDefault, unconfigured.deploymentDefault, blank.deploymentDefault],
        [SANDBOX_PROVIDER.INSTABOX, SANDBOX_PROVIDER.VERCEL, SANDBOX_PROVIDER.VERCEL],
      );
      assert.isDefined(configured.entry(SANDBOX_PROVIDER.INSTABOX));
      assert.isUndefined(unconfigured.entry(SANDBOX_PROVIDER.INSTABOX));
      assert.isUndefined(blank.entry(SANDBOX_PROVIDER.INSTABOX));
    }),
);

it.effect("whether a pause keeps memory is what each provider declares to ComputeSDK", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-instabox-key");
    vi.stubEnv("SAIL_API_KEY", "fixture-sail-key");

    const entries = yield* cloudSandboxEntries;

    const registry = yield* sandboxRegistry(entries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.hours(1),
    });

    const declared = yield* Effect.forEach(entries, ({ key }) =>
      Effect.map(
        registry.cloud(key),
        ({ capabilities }) => [key, capabilities.pauseKeepsMemory] as const,
      ),
    );

    assert.deepStrictEqual(Object.fromEntries(declared), {
      [SANDBOX_PROVIDER.VERCEL]: false,
      [SANDBOX_PROVIDER.SAIL]: true,
      [SANDBOX_PROVIDER.INSTABOX]: true,
    });
  }),
);

it.effect("a paused Instabox box is saved and deleted after 30 minutes unused", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-instabox-key");

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.hours(1),
    });

    const { pausedSavedAfter } = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);

    assert.deepStrictEqual(pausedSavedAfter, Duration.minutes(30));
  }),
);
