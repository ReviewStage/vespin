import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { ConfigProvider, Duration, Effect, Layer } from "effect";
import {
  putAwayChecked,
  SANDBOX_PLACEMENT,
  type SandboxProviderEntry,
  SandboxRegistry,
  sandboxRegistry,
  sandboxRegistryLayer,
} from "./registry.js";
import { memoryInstanceName, memorySandbox, memorySandboxEntry } from "./testing/index.js";
import { PUT_AWAY, SANDBOX_CAPABILITY, SandboxUnavailable } from "./vocabulary.js";

const UNEXTENDED_CAP = Duration.hours(1);

const builtUnder = (
  deploymentProvider?: string,
  cloudProviders: readonly (typeof SANDBOX_PROVIDER.VERCEL | typeof SANDBOX_PROVIDER.INSTABOX)[] = [
    SANDBOX_PROVIDER.VERCEL,
  ],
) =>
  Effect.gen(function* () {
    const provider = memorySandbox();

    const entries = Effect.succeed([
      ...cloudProviders.map((key) => memorySandboxEntry(key, provider, true)),
      memorySandboxEntry(SANDBOX_PROVIDER.HOST, provider, false),
    ]);

    return yield* SandboxRegistry.pipe(
      Effect.provide(
        sandboxRegistryLayer(entries, { unextendedCap: UNEXTENDED_CAP }).pipe(
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown(
                deploymentProvider === undefined ? {} : { SANDBOX_PROVIDER: deploymentProvider },
              ),
            ),
          ),
        ),
      ),
    );
  });

it.effect("refuses to open a device-only provider for a cloud agent", () =>
  Effect.gen(function* () {
    const registry = yield* sandboxRegistry(
      [memorySandboxEntry(SANDBOX_PROVIDER.HOST, memorySandbox(), false)],
      { deploymentDefault: SANDBOX_PROVIDER.VERCEL, unextendedCap: UNEXTENDED_CAP },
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

it.effect("defaults the deployment to the provider its configuration names", () =>
  Effect.gen(function* () {
    const registry = yield* builtUnder(` ${SANDBOX_PROVIDER.VERCEL}\n`);

    assert.equal(registry.deploymentDefault, SANDBOX_PROVIDER.VERCEL);
  }),
);

it.effect(
  "defaults an unconfigured deployment to Instabox when placeable, and falls back to its first cloud provider otherwise",
  () =>
    Effect.gen(function* () {
      const withInstabox = yield* builtUnder(undefined, [
        SANDBOX_PROVIDER.VERCEL,
        SANDBOX_PROVIDER.INSTABOX,
      ]);

      const withoutInstabox = yield* builtUnder(undefined, [SANDBOX_PROVIDER.VERCEL]);

      assert.deepStrictEqual(
        [withInstabox.deploymentDefault, withoutInstabox.deploymentDefault],
        [SANDBOX_PROVIDER.INSTABOX, SANDBOX_PROVIDER.VERCEL],
      );
    }),
);

it.effect.each([
  { case: "no provider", named: "nimbus" },
  { case: "a provider that runs only on a device", named: SANDBOX_PROVIDER.HOST },
])("refuses a deployment configured for $case", ({ named }) =>
  Effect.gen(function* () {
    const refused = yield* Effect.flip(builtUnder(named));

    assert.equal(refused._tag, "ConfigError");
  }),
);

it.effect.each([
  {
    case: "pause where its provider cannot",
    putAway: PUT_AWAY.PAUSE,
    capability: SANDBOX_CAPABILITY.PAUSE,
    hooks: {},
  },
  {
    case: "snapshot where its provider keeps none",
    putAway: PUT_AWAY.SNAPSHOT,
    capability: SANDBOX_CAPABILITY.SNAPSHOT,
    hooks: { keepsNoSnapshots: true, pauses: true },
  },
])("refuses an entry that prefers to $case", ({ putAway, capability, hooks }) =>
  Effect.gen(function* () {
    const entry = memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memorySandbox(hooks), true);

    const refused = yield* Effect.flip(putAwayChecked([{ ...entry, putAway }]));

    assert.deepEqual(
      [refused._tag, refused.capability, refused.provider],
      ["SandboxUnsupported", capability, SANDBOX_PROVIDER.VERCEL],
    );
  }),
);

it.effect(
  "a deployment asks its provider to keep a snapshot as long as the provider keeps one",
  () =>
    Effect.gen(function* () {
      const asked: number[] = [];
      const memory = memorySandbox();

      const entry: SandboxProviderEntry = {
        ...memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memory, true),
        snapshotExpiry: {
          after: Duration.days(30),
          take: async (instance, after) => {
            asked.push(Duration.toDays(after));
            const made = await memory.provider.snapshot?.create(memoryInstanceName(instance), {});
            assert.isDefined(made);

            return { id: made.id, metadata: made.metadata, expiresAt: undefined };
          },
        },
      };

      const registry = yield* sandboxRegistry([entry], {
        deploymentDefault: SANDBOX_PROVIDER.VERCEL,
        unextendedCap: Duration.hours(1),
      });

      const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.VERCEL);

      const opened = yield* sandbox.create({
        label: "agent-sandbox-fixture",
        from: { blank: true },
        tags: {},
        env: {},
      });

      yield* sandbox.snapshot(opened);

      assert.deepStrictEqual(asked, [30]);
    }),
);
