import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import { Option, Schema } from "effect";
import type {
  SnapshotProgressRead,
  SnapshotProgressReader,
  SnapshotSourceReader,
} from "../compute-sandbox.js";
import { SNAPSHOT_PROGRESS, type SnapshotProgress, type SnapshotTaking } from "../vocabulary.js";

const VERCEL_SNAPSHOTTING = "snapshotting";

const VERCEL_SNAPSHOT_CREATED = "created";

const INSTABOX_SNAPSHOT = { READY: "ready", PENDING: "pending" } as const;

const NO_SNAPSHOT: SnapshotProgress = { status: SNAPSHOT_PROGRESS.NONE };

const TAKING: SnapshotProgress = { status: SNAPSHOT_PROGRESS.TAKING, snapshotId: undefined };

const ListedSnapshotSchema = Schema.Struct({
  id: Schema.String,
  metadata: Schema.optionalKey(
    Schema.Struct({
      name: Schema.optionalKey(Schema.String),
      status: Schema.optionalKey(Schema.String),
    }),
  ),
});

type ListedSnapshot = typeof ListedSnapshotSchema.Type;

const listedSnapshotOf = Schema.decodeUnknownOption(ListedSnapshotSchema);

function vercelSandboxOf(instance: ProviderInstance | undefined): VercelSandbox | undefined {
  const box: unknown = instance?.getInstance();

  return box instanceof VercelSandbox ? box : undefined;
}

function isTaken(taking: SnapshotTaking, id: string, name: string | undefined): boolean {
  return taking.snapshotId === undefined ? name === taking.source : id === taking.snapshotId;
}

async function listedTaken(read: SnapshotProgressRead): Promise<ListedSnapshot | undefined> {
  const listed = await read.listed();

  return listed
    .flatMap((each) => Option.toArray(listedSnapshotOf(each)))
    .find((each) => isTaken(read.taking, each.id, each.metadata?.name));
}

function instaboxProgressOf(snapshot: ListedSnapshot): SnapshotProgress {
  switch (snapshot.metadata?.status ?? INSTABOX_SNAPSHOT.READY) {
    case INSTABOX_SNAPSHOT.READY:
      return { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: snapshot.id };
    case INSTABOX_SNAPSHOT.PENDING:
      return { status: SNAPSHOT_PROGRESS.TAKING, snapshotId: snapshot.id };
    default:
      return { status: SNAPSHOT_PROGRESS.FAILED, snapshotId: snapshot.id };
  }
}

export const vercelSnapshotSourceOf: SnapshotSourceReader = (instance) =>
  vercelSandboxOf(instance)?.currentSession().sessionId;

export const vercelSnapshotProgressOf: SnapshotProgressReader = async ({ instance, taking }) => {
  const box = vercelSandboxOf(instance);

  if (box === undefined) {
    return taking.snapshotId === undefined
      ? NO_SNAPSHOT
      : { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: taking.snapshotId };
  }

  const taken = (await (await box.listSnapshots()).toArray()).find((each) =>
    taking.snapshotId === undefined
      ? each.sourceSessionId === taking.source
      : each.id === taking.snapshotId,
  );

  if (taken !== undefined) {
    return taken.status === VERCEL_SNAPSHOT_CREATED
      ? { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: taken.id }
      : { status: SNAPSHOT_PROGRESS.FAILED, snapshotId: taken.id };
  }

  return box.status === VERCEL_SNAPSHOTTING && box.currentSession().sessionId === taking.source
    ? TAKING
    : NO_SNAPSHOT;
};

export const sailSnapshotProgressOf: SnapshotProgressReader = async (read) => {
  const taken = await listedTaken(read);

  return taken === undefined
    ? NO_SNAPSHOT
    : { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: taken.id };
};

export const instaboxSnapshotProgressOf: SnapshotProgressReader = async (read) => {
  const taken = await listedTaken(read);

  return taken === undefined ? NO_SNAPSHOT : instaboxProgressOf(taken);
};
