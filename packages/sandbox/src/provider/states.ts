import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import { Option, Schema } from "effect";
import type { SandboxSessionReader, SnapshotCreatedReader } from "../compute-sandbox.js";

const VERCEL_SNAPSHOT_CREATED = "created";

const vercelSnapshotReported = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

function vercelSandboxOf(instance: ProviderInstance): VercelSandbox | undefined {
  const box: unknown = instance.getInstance();

  return box instanceof VercelSandbox ? box : undefined;
}

export const vercelSessionOf: SandboxSessionReader = (instance) =>
  vercelSandboxOf(instance)?.currentSession().sessionId;

export function vercelSessionStartedAt(instance: ProviderInstance): number | undefined {
  const session = vercelSandboxOf(instance)?.currentSession();

  return (session?.startedAt ?? session?.createdAt)?.getTime();
}

export const vercelSnapshotCreated: SnapshotCreatedReader = (taken) =>
  Option.getOrUndefined(vercelSnapshotReported(taken.metadata))?.status === VERCEL_SNAPSHOT_CREATED;
