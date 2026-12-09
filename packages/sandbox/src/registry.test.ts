import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect } from "effect";
import {
  putAwayChecked,
  SANDBOX_PLACEMENT,
  type SandboxProviderEntry,
  sandboxRegistry,
} from "./registry.js";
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

it.effect.each([
  {
    deployment: "a capped",
    cap: { lifetime: Duration.hours(5), snapshotExpiry: Duration.days(7) },
    days: 7,
  },
  { deployment: "an uncapped", cap: undefined, days: 30 },
])("$deployment deployment asks its provider to keep a snapshot $days days", ({ cap, days }) =>
  Effect.gen(function* () {
    const asked: number[] = [];
    const memory = memorySandbox();

    const entry: SandboxProviderEntry = {
      ...memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memory.provider, true),
      snapshotExpiry: {
        after: Duration.days(30),
        take: async (_instance, after) => {
          asked.push(Duration.toDays(after));

          return { id: "snap_fixture", expiresAt: undefined };
        },
      },
    };

    const registry = sandboxRegistry([entry], {
      deploymentDefault: undefined,
      unextendedCap: Duration.hours(1),
      cap,
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.VERCEL);

    const opened = yield* sandbox.create({
      label: "agent-sandbox-fixture",
      from: { blank: true },
      tags: {},
      env: {},
    });

    yield* sandbox.snapshot(opened);

    assert.deepStrictEqual(asked, [days]);
  }),
);
