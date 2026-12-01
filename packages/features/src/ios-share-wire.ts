import { Schema as EffectSchema, Option } from "effect";
import { type ClientIdentity, clientHeaders } from "./client-identity.js";
import { managerFaceSchema } from "./manager-face.js";
import { MODEL_PROVIDER } from "./models-wire.js";
import { TASK_STATUS, type TaskSummary } from "./task-wire.js";
import { newestRepositories, workspaceReaches } from "./tasks-model.js";
import type { Workspace } from "./workspace-wire.js";

interface ShareWorkspace {
  readonly id: string;
  readonly name: string;
  readonly repositories: readonly string[];
}

interface ShareService {
  readonly origin: string;
  readonly headers: Readonly<Record<string, string>>;
}

export const SHARE_DESTINATION_KIND = {
  MANAGER: "manager",
  AGENT: "agent",
  THREAD: "thread",
  TASK: "task",
} as const;

export type ShareDestinationKind =
  (typeof SHARE_DESTINATION_KIND)[keyof typeof SHARE_DESTINATION_KIND];

export const SHARE_DESTINATION_BOUNDS = {
  MANAGERS: 10,
  THREADS: 15,
  TASKS: 15,
  AGENTS: 10,
  MAX_NAME_CHARS: 120,
} as const;

const destinationName = EffectSchema.String.check(
  EffectSchema.isMaxLength(SHARE_DESTINATION_BOUNDS.MAX_NAME_CHARS),
);

const taskStatus = EffectSchema.Literals(Object.values(TASK_STATUS));

const shareDestinationSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: EffectSchema.Literal(SHARE_DESTINATION_KIND.MANAGER),
    id: EffectSchema.String,
    name: destinationName,
    face: EffectSchema.optionalKey(managerFaceSchema),
    at: EffectSchema.Number,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(SHARE_DESTINATION_KIND.AGENT),
    id: EffectSchema.String,
    name: destinationName,
    task: destinationName,
    harness: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(MODEL_PROVIDER))),
    at: EffectSchema.Number,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(SHARE_DESTINATION_KIND.THREAD),
    id: EffectSchema.String,
    title: destinationName,
    agentId: EffectSchema.String,
    holder: destinationName,
    holderStatus: EffectSchema.optionalKey(taskStatus),
    holderFace: EffectSchema.optionalKey(managerFaceSchema),
    at: EffectSchema.Number,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(SHARE_DESTINATION_KIND.TASK),
    id: EffectSchema.String,
    name: destinationName,
    status: taskStatus,
    at: EffectSchema.Number,
  }),
]);

export type ShareDestination = typeof shareDestinationSchema.Type;

export interface ShareDestinations {
  readonly workspaceId: string;
  readonly rows: readonly ShareDestination[];
}

interface ShareSnapshot {
  readonly accountId: string;
  readonly chosenWorkspaceId: string | undefined;
  readonly workspaces: readonly ShareWorkspace[];
  readonly service: ShareService;
  readonly destinations?: ShareDestinations | undefined;
}

export const SHARE_DRAFT_PICTURE_FILES = [
  "share-draft-picture-1.jpg",
  "share-draft-picture-2.jpg",
  "share-draft-picture-3.jpg",
  "share-draft-picture-4.jpg",
] as const;

export type ShareDraftPictureFile = (typeof SHARE_DRAFT_PICTURE_FILES)[number];

const SHARE_DRAFT_MAX_DESTINATIONS =
  SHARE_DESTINATION_BOUNDS.MANAGERS +
  SHARE_DESTINATION_BOUNDS.THREADS +
  SHARE_DESTINATION_BOUNDS.TASKS +
  SHARE_DESTINATION_BOUNDS.AGENTS +
  1;

const shareDraftSchema = EffectSchema.Struct({
  accountId: EffectSchema.String,
  prompt: EffectSchema.String,
  pictures: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(SHARE_DRAFT_PICTURE_FILES)),
  ),
  workspaceId: EffectSchema.optionalKey(EffectSchema.String),
  repository: EffectSchema.optionalKey(EffectSchema.String),
  destinations: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.String).check(
      EffectSchema.isMaxLength(SHARE_DRAFT_MAX_DESTINATIONS),
    ),
  ),
  /** The key each place's write went under in the share sheet, by the place's id, so the app sends a write that may have landed again under the same key, never as a second; none for a draft kept before the sheet sent. */
  keys: EffectSchema.optionalKey(
    EffectSchema.Record(EffectSchema.String, EffectSchema.String).check(
      EffectSchema.makeFilter((keys) => Object.keys(keys).length <= SHARE_DRAFT_MAX_DESTINATIONS),
    ),
  ),
  /** The id New task's task was minted under in the share sheet, so a task it may have made is never made twice. */
  taskId: EffectSchema.optionalKey(EffectSchema.String),
  keptAt: EffectSchema.Number,
});

export type ShareDraft = typeof shareDraftSchema.Type;

const decodeDraft = EffectSchema.decodeUnknownOption(EffectSchema.fromJsonString(shareDraftSchema));

/** The draft's file text, as the share extension keeps it for the app to read back (`shareDraftOf`). */
export function shareDraftJson(draft: ShareDraft): string {
  return JSON.stringify(EffectSchema.encodeSync(shareDraftSchema)(draft));
}

/** Where a share is sent, read only where it names the service over HTTPS, or a development server on this machine, so the token never travels in the clear. */
const shareServiceSchema = EffectSchema.Struct({
  origin: EffectSchema.String.check(
    EffectSchema.makeFilter((origin) => {
      if (!URL.canParse(origin)) return false;
      const { protocol, hostname } = new URL(origin);

      return protocol === "https:" || hostname === "localhost";
    }),
  ),
  headers: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
});

/** The snapshot as the share extension reads it, its destinations read on their own. */
const shareSnapshotReadSchema = EffectSchema.Struct({
  accountId: EffectSchema.String,
  chosenWorkspaceId: EffectSchema.optionalKey(EffectSchema.String),
  workspaces: EffectSchema.Array(
    EffectSchema.Struct({
      id: EffectSchema.String,
      name: EffectSchema.String,
      repositories: EffectSchema.Array(EffectSchema.String),
    }),
  ),
  service: shareServiceSchema,
  destinations: EffectSchema.optionalKey(EffectSchema.Unknown),
});

const shareDestinationsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.String,
  rows: EffectSchema.Array(shareDestinationSchema),
});

const decodeSnapshotRead = EffectSchema.decodeUnknownOption(
  EffectSchema.fromJsonString(shareSnapshotReadSchema),
);

const decodeDestinations = EffectSchema.decodeUnknownOption(shareDestinationsSchema);

/** What the share extension's page reads of the snapshot. */
export interface ShareSnapshotRead {
  readonly accountId: string;
  readonly chosenWorkspaceId: string | undefined;
  readonly workspaces: readonly ShareWorkspace[];
  readonly service: ShareService;
  /** Where a share may go; none where the app wrote none, or wrote a list this build does not read, when New task stands alone. */
  readonly destinations: ShareDestinations | undefined;
}

/**
 * The snapshot the app wrote, as the share extension's page reads it, or
 * none where it does not read or names no service the token may go to.
 * Note that a list of destinations this build cannot read, such as one a
 * newer app wrote with a kind it does not know, leaves the page New task
 * alone rather than refusing the snapshot whole.
 */
export function shareSnapshotRead(json: string): ShareSnapshotRead | undefined {
  const read = Option.getOrUndefined(decodeSnapshotRead(json));

  if (read === undefined) return undefined;

  return {
    accountId: read.accountId,
    chosenWorkspaceId: read.chosenWorkspaceId,
    workspaces: read.workspaces,
    service: read.service,
    destinations: Option.getOrUndefined(decodeDestinations(read.destinations)),
  };
}

export function shareDraftOf(json: string, accountId: string): ShareDraft | undefined {
  const read = decodeDraft(json);

  return Option.isSome(read) && read.value.accountId === accountId ? read.value : undefined;
}

function workspaceRepositories(
  workspace: Workspace,
  recent: readonly string[],
  listed: readonly string[] | undefined,
): readonly string[] {
  const reached = recent.filter(
    (repository) =>
      workspaceReaches(workspace, repository) &&
      (listed === undefined || listed.includes(repository)),
  );

  return [...new Set([...reached, ...(listed ?? [])])];
}

const keptDestinationsSchema = EffectSchema.Struct({
  accountId: EffectSchema.String,
  destinations: EffectSchema.optionalKey(
    EffectSchema.Struct({
      workspaceId: EffectSchema.String,
      rows: EffectSchema.Array(shareDestinationSchema),
    }),
  ),
});

const decodeKeptDestinations = EffectSchema.decodeUnknownOption(
  EffectSchema.fromJsonString(keptDestinationsSchema),
);

export function snapshotDestinationsOf(
  json: string,
  accountId: string,
): ShareDestinations | undefined {
  const read = decodeKeptDestinations(json);

  return Option.isSome(read) && read.value.accountId === accountId
    ? read.value.destinations
    : undefined;
}

export function shareSnapshotOf(
  accountId: string,
  chosenWorkspaceId: string | undefined,
  workspaces: readonly Workspace[],
  tasks: readonly Pick<TaskSummary, "id" | "repository" | "createdAt">[],
  listedOf: (workspaceId: string) => readonly string[] | undefined,
  service: { readonly origin: string; readonly client: ClientIdentity },
  destinations?: ShareDestinations,
): ShareSnapshot {
  const recent = newestRepositories(tasks);

  return {
    accountId,
    chosenWorkspaceId,
    workspaces: workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      repositories: workspaceRepositories(workspace, recent, listedOf(workspace.id)),
    })),
    service: { origin: service.origin, headers: clientHeaders(service.client) },
    ...(destinations === undefined ? undefined : { destinations }),
  };
}
