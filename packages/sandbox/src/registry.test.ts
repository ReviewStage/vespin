import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect } from "effect";
import { cloudSandboxEntries } from "./provider/sandbox-provider.js";
import { putAwayChecked, SANDBOX_PLACEMENT, sandboxRegistry } from "./registry.js";
import { memorySandbox, memorySandboxEntry } from "./testing/index.js";
import { PUT_AWAY, SANDBOX_CAPABILITY, SandboxUnavailable } from "./vocabulary.js";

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
    const entry = memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memorySandbox(hooks).provider, true);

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
      const registry = sandboxRegistry(yield* cloudSandboxEntries, {
        deploymentDefault: undefined,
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
