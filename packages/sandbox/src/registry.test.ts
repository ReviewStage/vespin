import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { ConfigProvider, Duration, Effect, Layer } from "effect";
import { cloudSandboxEntries } from "./provider/sandbox-provider.js";
import {
  putAwayChecked,
  SANDBOX_PLACEMENT,
  SandboxRegistry,
  sandboxRegistry,
  sandboxRegistryLayer,
} from "./registry.js";
import { memorySandbox, memorySandboxEntry } from "./testing/index.js";
import { PUT_AWAY, SANDBOX_CAPABILITY, SandboxUnavailable } from "./vocabulary.js";

const UNEXTENDED_CAP = Duration.hours(1);

const builtUnder = (deploymentProvider: string) =>
  Effect.gen(function* () {
    const provider = memorySandbox();

    const entries = Effect.succeed([
      memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, provider, true),
      memorySandboxEntry(SANDBOX_PROVIDER.HOST, provider, false),
    ]);

    return yield* SandboxRegistry.pipe(
      Effect.provide(
        sandboxRegistryLayer(entries, { unextendedCap: UNEXTENDED_CAP }).pipe(
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({ SANDBOX_PROVIDER: deploymentProvider }),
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
  "Instabox's route holds at the machine's documented host, its id without the m_ prefix, and at no other machine's",
  () =>
    Effect.gen(function* () {
      const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
        deploymentDefault: SANDBOX_PROVIDER.INSTABOX,
        unextendedCap: Duration.hours(1),
      });

      const instabox = yield* registry.open({
        kind: SANDBOX_PLACEMENT.CLOUD,
        provider: SANDBOX_PROVIDER.INSTABOX,
        organizationId: "organization",
      });

      assert.deepEqual(
        [
          "https://9400-abc123.instabox.dev/?_token=ibp_fixture",
          "https://9400-def456.instabox.dev/?_token=ibp_fixture",
        ].map((url) => instabox.routeHolds("m_abc123", 9400, url)),
        [true, false],
      );
    }),
);
