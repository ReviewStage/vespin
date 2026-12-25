import { arrayReadingKnown } from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import { type ClientIdentity, clientHeaders } from "./client-identity.js";
import type { KeptShareChats } from "./ios-share-chats.js";
import {
  drawableManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
  type ManagerFaceCharacter,
  type ManagerFaceColor,
  managerFaceSchema,
} from "./manager-face.js";
import { MODEL_PROVIDER } from "./models-wire.js";
import { TASK_STATUS } from "./task-wire.js";

interface ShareService {
  readonly origin: string;
  readonly headers: Readonly<Record<string, string>>;
}

export const SHARE_DESTINATION_KIND = {
  MANAGER: "manager",
  AGENT: "agent",
  THREAD: "thread",
} as const;

export type ShareDestinationKind =
  (typeof SHARE_DESTINATION_KIND)[keyof typeof SHARE_DESTINATION_KIND];

export const SHARE_DESTINATION_BOUNDS = {
  MANAGERS: 10,
  THREADS: 15,
  AGENTS: 10,
  MAX_NAME_CHARS: 120,
} as const;

const destinationName = EffectSchema.String.check(
  EffectSchema.isMaxLength(SHARE_DESTINATION_BOUNDS.MAX_NAME_CHARS),
);

const taskStatus = EffectSchema.Literals(Object.values(TASK_STATUS));

const shareManagerDestinationSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SHARE_DESTINATION_KIND.MANAGER),
  id: EffectSchema.String,
  name: destinationName,
  face: EffectSchema.optionalKey(managerFaceSchema),
  at: EffectSchema.Number,
});

export type ShareManagerDestination = typeof shareManagerDestinationSchema.Type;

const shareDestinationSchema = EffectSchema.Union([
  shareManagerDestinationSchema,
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
]);

const shareDestinationRowsSchema = arrayReadingKnown(shareDestinationSchema);

export type ShareDestination = typeof shareDestinationSchema.Type;

export interface ShareDestinations {
  readonly workspaceId: string;
  readonly chief?: ShareManagerDestination | undefined;
  readonly rows: readonly ShareDestination[];
}

interface ShareChief {
  readonly id: string;
  readonly workspaceName: string;
}

interface ShareSnapshot {
  readonly accountId: string;
  readonly chief?: ShareChief | undefined;
  readonly service: ShareService;
  readonly destinations?: ShareDestinations | undefined;
  readonly pictures: Readonly<Record<string, string>>;
  readonly chats?: KeptShareChats | undefined;
}

export const SHARE_DRAFT_PICTURE_FILES = [
  "share-draft-picture-1.jpg",
  "share-draft-picture-2.jpg",
  "share-draft-picture-3.jpg",
  "share-draft-picture-4.jpg",
] as const;

export type ShareDraftPictureFile = (typeof SHARE_DRAFT_PICTURE_FILES)[number];

const SHARE_DRAFT_MAX_DESTINATIONS = 51;

const shareDraftSchema = EffectSchema.Struct({
  accountId: EffectSchema.String,
  prompt: EffectSchema.String,
  pictures: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(SHARE_DRAFT_PICTURE_FILES)),
  ),
  destinations: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.String).check(
      EffectSchema.isMaxLength(SHARE_DRAFT_MAX_DESTINATIONS),
    ),
  ),
  keys: EffectSchema.optionalKey(
    EffectSchema.Record(EffectSchema.String, EffectSchema.String).check(
      EffectSchema.makeFilter((keys) => Object.keys(keys).length <= SHARE_DRAFT_MAX_DESTINATIONS),
    ),
  ),
  thread: EffectSchema.optionalKey(EffectSchema.String),
  keptAt: EffectSchema.Number,
});

export type ShareDraft = typeof shareDraftSchema.Type;

const decodeDraft = EffectSchema.decodeUnknownOption(EffectSchema.fromJsonString(shareDraftSchema));

export function shareDraftJson(draft: ShareDraft): string {
  return JSON.stringify(EffectSchema.encodeSync(shareDraftSchema)(draft));
}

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

const shareSnapshotReadSchema = EffectSchema.Struct({
  accountId: EffectSchema.String,
  service: shareServiceSchema,
  destinations: EffectSchema.optionalKey(EffectSchema.Unknown),
  pictures: EffectSchema.optionalKey(EffectSchema.Record(EffectSchema.String, EffectSchema.String)),
});

const shareDestinationsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.String,
  chief: EffectSchema.optionalKey(shareManagerDestinationSchema),
  rows: shareDestinationRowsSchema,
});

const decodeSnapshotRead = EffectSchema.decodeUnknownOption(
  EffectSchema.fromJsonString(shareSnapshotReadSchema),
);

const decodeDestinations = EffectSchema.decodeUnknownOption(shareDestinationsSchema);

export interface ShareSnapshotRead {
  readonly accountId: string;
  readonly service: ShareService;
  readonly destinations: ShareDestinations | undefined;
  readonly pictures: ReadonlyMap<string, string>;
}

export function shareSnapshotRead(json: string): ShareSnapshotRead | undefined {
  const read = Option.getOrUndefined(decodeSnapshotRead(json));

  if (read === undefined) return undefined;

  return {
    accountId: read.accountId,
    service: read.service,
    destinations: Option.getOrUndefined(decodeDestinations(read.destinations)),
    pictures: new Map(Object.entries(read.pictures ?? {})),
  };
}

export function shareDraftOf(json: string, accountId: string): ShareDraft | undefined {
  const read = decodeDraft(json);

  return Option.isSome(read) && read.value.accountId === accountId ? read.value : undefined;
}

const keptDestinationsSchema = EffectSchema.Struct({
  accountId: EffectSchema.String,
  destinations: EffectSchema.optionalKey(
    EffectSchema.Struct({
      workspaceId: EffectSchema.String,
      chief: EffectSchema.optionalKey(shareManagerDestinationSchema),
      rows: shareDestinationRowsSchema,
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
  workspaceName: string | undefined,
  service: { readonly origin: string; readonly client: ClientIdentity },
  destinations: ShareDestinations | undefined,
  pictures: ReadonlyMap<string, string>,
  chats?: KeptShareChats | undefined,
): ShareSnapshot {
  const chief = destinations?.chief;

  return {
    accountId,
    ...(chief === undefined || workspaceName === undefined
      ? undefined
      : { chief: { id: chief.id, workspaceName } }),
    service: { origin: service.origin, headers: clientHeaders(service.client) },
    ...(destinations === undefined ? undefined : { destinations }),
    pictures: Object.fromEntries(pictures),
    ...(chats === undefined || Object.keys(chats).length === 0 ? undefined : { chats }),
  };
}

const shareSuggestionTargetSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.String.check(EffectSchema.isNonEmpty()),
  agentId: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export type ShareSuggestionTarget = typeof shareSuggestionTargetSchema.Type;

const decodeSuggestionTarget = EffectSchema.decodeUnknownOption(
  EffectSchema.fromJsonString(shareSuggestionTargetSchema),
);

export function shareSuggestionConversationId(target: ShareSuggestionTarget): string {
  return JSON.stringify(EffectSchema.encodeSync(shareSuggestionTargetSchema)(target));
}

export function shareSuggestionTargetOf(conversationId: string): ShareSuggestionTarget | undefined {
  return Option.getOrUndefined(decodeSuggestionTarget(conversationId));
}

export interface ManagerSuggestionDonation {
  readonly conversationId: string;
  readonly agentId: string;
  readonly name: string;
  readonly character: ManagerFaceCharacter;
  readonly color: ManagerFaceColor;
  readonly emoji?: string | undefined;
  readonly glyph?: string | undefined;
  readonly at?: number | undefined;
}

export const SHARE_SUGGESTION_SEED = {
  MAX_MANAGERS: 6,
  COOLDOWN_MS: 6 * 60 * 60 * 1000,
} as const;

export function managerSuggestionDonationOf(input: {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly name: string;
  readonly face?: ManagerFace | undefined;
  readonly at?: number | undefined;
}): ManagerSuggestionDonation {
  const face = input.face === undefined ? undefined : drawableManagerFace(input.face);

  const at =
    input.at !== undefined && Number.isFinite(input.at) && input.at > 0 ? input.at : undefined;

  return {
    conversationId: shareSuggestionConversationId({
      workspaceId: input.workspaceId,
      agentId: input.agentId,
    }),
    agentId: input.agentId,
    name: input.name,
    character: face?.character ?? MANAGER_FACE_CHARACTER.GHOST,
    color: face?.color ?? MANAGER_FACE_COLOR.YELLOW,
    ...(face?.emoji === undefined ? undefined : { emoji: face.emoji }),
    ...(face?.glyph === undefined ? undefined : { glyph: face.glyph }),
    ...(at === undefined ? undefined : { at }),
  };
}

export function managerSuggestionSeedsOf(
  destinations: ShareDestinations,
  donatedAt: ReadonlyMap<string, number>,
  now: number,
): readonly ManagerSuggestionDonation[] {
  const seen = new Set<string>();
  const managers: ShareManagerDestination[] = [];

  if (destinations.chief !== undefined) {
    seen.add(destinations.chief.id);
    managers.push(destinations.chief);
  }

  for (const row of destinations.rows) {
    if (managers.length >= SHARE_SUGGESTION_SEED.MAX_MANAGERS) break;

    if (row.kind !== SHARE_DESTINATION_KIND.MANAGER || seen.has(row.id)) continue;
    seen.add(row.id);
    managers.push(row);
  }

  return managers.flatMap((manager) => {
    const donation = managerSuggestionDonationOf({
      workspaceId: destinations.workspaceId,
      agentId: manager.id,
      name: manager.name,
      face: manager.face,
      at: manager.at,
    });

    const last = donatedAt.get(donation.conversationId);

    return last !== undefined && now - last < SHARE_SUGGESTION_SEED.COOLDOWN_MS ? [] : [donation];
  });
}

export function suggestedSharePick(
  conversationId: string | undefined,
  destinations: ShareDestinations | undefined,
): string | undefined {
  if (conversationId === undefined || destinations === undefined) return undefined;
  const target = shareSuggestionTargetOf(conversationId);

  if (target === undefined || target.workspaceId !== destinations.workspaceId) return undefined;

  const all =
    destinations.chief === undefined
      ? destinations.rows
      : [destinations.chief, ...destinations.rows];

  return all.find((row) => row.kind === SHARE_DESTINATION_KIND.MANAGER && row.id === target.agentId)
    ?.id;
}
