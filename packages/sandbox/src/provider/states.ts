import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import { Duration, Option, Schema } from "effect";
import type {
  SandboxEndsByReader,
  SandboxSessionReader,
  SnapshotCreatedReader,
} from "../compute-sandbox.js";

const VERCEL_SNAPSHOT_CREATED = "created";

const VERCEL_SESSION_LONGEST = Duration.hours(24);

const vercelSnapshotReported = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

const instaboxReported = Schema.decodeUnknownOption(
  Schema.Struct({
    machine: Schema.Struct({ archiveAt: Schema.optional(Schema.NullOr(Schema.String)) }),
  }),
);

function vercelSandboxOf(instance: ProviderInstance): VercelSandbox | undefined {
  const box: unknown = instance.getInstance();

  return box instanceof VercelSandbox ? box : undefined;
}

export const vercelSessionOf: SandboxSessionReader = (instance) =>
  vercelSandboxOf(instance)?.currentSession().sessionId;

function vercelSessionStartOf(box: VercelSandbox): number | undefined {
  try {
    const session = box.currentSession();

    return (session.startedAt ?? session.createdAt).getTime();
  } catch {
    return undefined;
  }
}

export const vercelEndsByOf: SandboxEndsByReader = (instance) => {
  const box = vercelSandboxOf(instance);
  const startedAt = box === undefined ? undefined : vercelSessionStartOf(box);

  return startedAt === undefined
    ? undefined
    : startedAt + Duration.toMillis(VERCEL_SESSION_LONGEST);
};

export const instaboxEndsByOf: SandboxEndsByReader = (instance) => {
  const archiveAt = Option.getOrUndefined(instaboxReported(instance.getInstance()))?.machine
    .archiveAt;

  return archiveAt == null ? undefined : Date.parse(archiveAt);
};

export const vercelSnapshotCreated: SnapshotCreatedReader = (taken) =>
  Option.getOrUndefined(vercelSnapshotReported(taken.metadata))?.status === VERCEL_SNAPSHOT_CREATED;
