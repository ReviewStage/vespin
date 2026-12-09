import { Sailbox } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import { Duration } from "effect";
import type { SandboxSnapshotExpiry } from "../compute-sandbox.js";
import type { SandboxSnapshot } from "../vocabulary.js";

const SNAPSHOT_RETENTION = Duration.days(30);

type NativeHandle = Pick<ProviderInstance, "getInstance">;

function vercelSandboxOf(instance: NativeHandle): VercelSandbox {
  const native: unknown = instance.getInstance();

  if (!(native instanceof VercelSandbox)) throw new Error("the sandbox handle is not Vercel's");

  return native;
}

function sailboxOf(instance: NativeHandle): Sailbox {
  const native: unknown = instance.getInstance();

  if (!(native instanceof Sailbox)) throw new Error("the sandbox handle is not a Sailbox");

  return native;
}

export const VERCEL_SNAPSHOT_EXPIRY: SandboxSnapshotExpiry = {
  after: SNAPSHOT_RETENTION,
  take: async (instance, after): Promise<SandboxSnapshot> => {
    const taken = await vercelSandboxOf(instance).snapshot({
      expiration: Duration.toMillis(after),
    });

    return { id: taken.snapshotId, expiresAt: taken.expiresAt };
  },
};

export const SAIL_SNAPSHOT_EXPIRY: SandboxSnapshotExpiry = {
  after: SNAPSHOT_RETENTION,
  take: async (instance, after): Promise<SandboxSnapshot> => {
    const taken = await sailboxOf(instance).checkpoint({
      ttlSeconds: Math.ceil(Duration.toSeconds(after)),
    });

    return { id: taken.checkpointId, expiresAt: taken.expiresAt };
  },
};
