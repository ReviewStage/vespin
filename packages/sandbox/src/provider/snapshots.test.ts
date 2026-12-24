import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { type CheckpointOptions, Sailbox } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import { Effect } from "effect";
import { cloudSandboxEntries } from "./cloud-sandbox-entries.js";

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

const EXPIRES_AT = new Date("2027-01-08T09:00:00Z");

type NativeHandle = Pick<ProviderInstance, "getInstance">;

interface VercelSnapshotOptions {
  readonly expiration?: number;
}

it.effect.each([
  {
    provider: SANDBOX_PROVIDER.VERCEL,
    handle: (asked: object[]): NativeHandle => ({
      getInstance: () =>
        Object.assign(Object.create(VercelSandbox.prototype), {
          snapshot: async (options: VercelSnapshotOptions) => {
            asked.push(options);

            return { snapshotId: "snap_fixture", expiresAt: EXPIRES_AT };
          },
        }),
    }),
    expected: { expiration: THIRTY_DAYS_SECONDS * 1000 },
    id: "snap_fixture",
  },
  {
    provider: SANDBOX_PROVIDER.SAIL,
    handle: (asked: object[]): NativeHandle => ({
      getInstance: () =>
        Object.assign(Object.create(Sailbox.prototype), {
          checkpoint: async (options: CheckpointOptions) => {
            asked.push(options);

            return { checkpointId: "sbcp_fixture", expiresAt: EXPIRES_AT };
          },
        }),
    }),
    expected: { ttlSeconds: THIRTY_DAYS_SECONDS },
    id: "sbcp_fixture",
  },
])(
  "a $provider snapshot asks its provider for 30 days and answers the expiry it was given",
  ({ provider, handle, expected, id }) =>
    Effect.gen(function* () {
      const entry = (yield* cloudSandboxEntries).find((each) => each.key === provider);
      const expiry = entry?.snapshotExpiry;
      assert.ok(expiry !== undefined);
      const asked: object[] = [];

      const taken = yield* Effect.promise(() =>
        expiry.take(handle(asked), expiry.after, undefined),
      );

      assert.deepStrictEqual(asked, [expected]);
      assert.deepStrictEqual(
        { id: taken.id, expiresAt: taken.expiresAt },
        { id, expiresAt: EXPIRES_AT },
      );
    }),
);
