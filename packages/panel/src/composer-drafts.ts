import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  type AgentAttachment,
  DIFF_SIDE,
  inlineAttachmentsOf,
  isUploadedAttachment,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
import type {
  ComposerDraftFileParams,
  ComposerDraftPutParams,
  ComposerDraftRemoveParams,
} from "@repo/features/composer-draft-view";
import {
  COMPOSER_DRAFT_BOUNDS,
  COMPOSER_DRAFT_PLACE,
  type ComposerDraftFile,
  type ComposerDraftFilePut,
  type ComposerDraftPlace,
  composerDraftPlaceKey,
} from "@repo/features/composer-draft-wire";
import { DESCRIPTION_COMMENT_SCOPE } from "@repo/features/description-comment-wire";
import { unescapedMarkers, writtenMarkers } from "@repo/features/file-marker";
import {
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxFormValue,
  type InboxItem,
  type InboxReplyKind,
  inboxFormValueSchema,
} from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { createRest, type Rest } from "@repo/ui";
import { EXCESS_KEYS } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { createStore, type ReadonlyStore, Store, useSelector } from "@tanstack/react-store";
import { Duration, Record as EffectRecord, Equal, Option, Schema } from "effect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { askAct } from "./act.js";
import { actMutation } from "./act-mutations.js";
import { forgetDraftFiles, keepDraftFiles, moveDraftFiles, readDraftFiles } from "./draft-files.js";
import { readKept, readKeptText, writeKept, writeKeptText } from "./kept-storage.js";
import { composerDraftsQuery, useHeld } from "./live-reads.js";
import type { BoxWords } from "./tasks/box-words.js";

const STORAGE_KEY = "app.composerDrafts";

const MAX_KEPT = 200;

const STORE_PAUSE = Duration.millis(300);

const CLOUD_SYNC_PAUSE = Duration.millis(1500);

export const DRAFT_PLACE = {
  AGENT: "agent",
  NEW_AGENT: "newAgent",
  INBOX: "inbox",
  NEW_TASK: "newTask",
  NEW_AUTOMATION: "newAutomation",
  DESCRIPTION_COMMENT: "descriptionComment",
  BROWSER_NOTE: "browserNote",
  LINE_COMMENT: "lineComment",
  REVIEW_REPLY: "reviewReply",
  EDIT: "edit",
  SAVED: "saved",
} as const;

const draftPlaceSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.AGENT),
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.String,
    thread: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.NEW_AGENT),
    taskId: Schema.String,
    draftId: Schema.String,
    fork: Schema.optionalKey(
      Schema.Struct({
        agentId: Schema.String,
        messageId: Schema.optionalKey(Schema.String),
        opening: Schema.String,
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.INBOX),
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.String,
    itemId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.NEW_TASK),
    workspaceId: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.NEW_AUTOMATION),
    workspaceId: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.DESCRIPTION_COMMENT),
    taskId: Schema.String,
    on: Schema.Union([
      Schema.Struct({ threadId: Schema.String, entryId: Schema.String }),
      Schema.Struct({ threadId: Schema.String }),
      Schema.Struct({
        quote: Schema.String,
        scope: Schema.Literals(Object.values(DESCRIPTION_COMMENT_SCOPE)),
      }),
    ]),
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.BROWSER_NOTE),
    agentId: Schema.String,
    tabId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.LINE_COMMENT),
    repository: Schema.String,
    number: Schema.Number,
    path: Schema.String,
    side: Schema.Literals(Object.values(DIFF_SIDE)),
    line: Schema.Number,
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.REVIEW_REPLY),
    threadId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.EDIT),
    agentId: Schema.String,
    messageId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal(DRAFT_PLACE.SAVED),
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.String,
    thread: Schema.optionalKey(Schema.String),
    savedId: Schema.String,
  }),
]);

export type DraftPlace = typeof draftPlaceSchema.Type;

const pageElementSchema = Schema.Struct({
  path: Schema.String,
  quote: Schema.String,
  section: Schema.String,
  words: Schema.optionalKey(Schema.Literal(true)),
});

export type DraftPageElement = typeof pageElementSchema.Type;

const storedDraftSchema = Schema.Struct({
  accountId: Schema.NullOr(Schema.String),
  place: draftPlaceSchema,
  text: Schema.String,
  choices: Schema.optionalKey(Schema.Array(Schema.String)),
  values: Schema.optionalKey(Schema.Array(inboxFormValueSchema)),
  steps: Schema.optionalKey(Schema.Array(Schema.Number)),
  press: Schema.optionalKey(Schema.Literals(Object.values(INBOX_REPLY))),
  dropped: Schema.optionalKey(Schema.Array(Schema.String)),
  revision: Schema.optionalKey(Schema.Number),
  element: Schema.optionalKey(pageElementSchema),
  repository: Schema.optionalKey(Schema.String),
  updatedAt: Schema.optionalKey(Schema.Number),
  synced: Schema.optionalKey(Schema.Literal(true)),
});

const storedEntries = Schema.fromJsonString(Schema.Array(Schema.Unknown));

const decodeEntry = Schema.decodeUnknownOption(storedDraftSchema, {
  onExcessProperty: EXCESS_KEYS.REFUSE,
});

type StoredDraft = typeof storedDraftSchema.Type;

type Owner = string | null;

export interface Draft {
  readonly text: string;
  readonly attachments: readonly MessageAttachment[];
  readonly choices: readonly string[];
  readonly values: readonly InboxFormValue[];
  readonly steps?: readonly number[] | undefined;
  readonly press?: InboxReplyKind | undefined;
  readonly dropped?: readonly string[] | undefined;
  readonly revision?: number | undefined;
  readonly element?: DraftPageElement | undefined;
  readonly repository?: string | undefined;
}

export interface KeptDraft<Place extends DraftPlace = DraftPlace> extends Draft {
  readonly place: Place;
  readonly updatedAt?: number | undefined;
  readonly synced?: true | undefined;
}

export type NewAgentPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.NEW_AGENT }>;

export type InboxPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.INBOX }>;

export type DescriptionCommentPlace = Extract<
  DraftPlace,
  { kind: typeof DRAFT_PLACE.DESCRIPTION_COMMENT }
>;

export type BrowserNotePlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.BROWSER_NOTE }>;

export type LineCommentPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.LINE_COMMENT }>;

export type EditPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.EDIT }>;

export type SavedPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.SAVED }>;

export const EMPTY_DRAFT: Draft = { text: "", attachments: [], choices: [], values: [] };

function stored(draft: Draft): boolean {
  return (
    draft.text !== "" ||
    draft.choices.length > 0 ||
    draft.values.length > 0 ||
    (draft.steps ?? []).length > 0 ||
    draft.press !== undefined ||
    (draft.dropped ?? []).length > 0
  );
}

function holds(draft: Draft): boolean {
  return stored(draft) || draft.attachments.length > 0;
}

interface StoredRead {
  readonly text: string | null;
  readonly entries: readonly StoredDraft[];
}

let storedLast: StoredRead = { text: null, entries: [] };

const entryTexts = new WeakMap<StoredDraft, string>();

function entryText(entry: StoredDraft): string {
  const known = entryTexts.get(entry);

  if (known !== undefined) return known;
  const text = JSON.stringify(Schema.encodeSync(storedDraftSchema)(entry));
  entryTexts.set(entry, text);

  return text;
}

function readStored(): readonly StoredDraft[] {
  const text = readKeptText(STORAGE_KEY);

  if (text === storedLast.text) return storedLast.entries;

  const entries =
    text === null
      ? []
      : Option.getOrElse(Schema.decodeUnknownOption(storedEntries)(text), () => []).flatMap(
          (entry) => Option.toArray(decodeEntry(entry)),
        );

  storedLast = { text, entries };

  return entries;
}

function writeStored(entries: readonly StoredDraft[]): boolean {
  const text = `[${entries.map(entryText).join(",")}]`;

  if (!writeKeptText(STORAGE_KEY, text)) return false;
  storedLast = { text, entries };

  return true;
}

function readDrafts(owner: Owner): readonly KeptDraft[] {
  return readStored()
    .filter((kept) => kept.accountId === owner)
    .map(({ place, text, choices = [], values = [], ...rest }) => {
      const { steps, press, dropped, revision, element, repository, updatedAt, synced } = rest;

      return {
        place,
        text,
        attachments: [],
        choices,
        values,
        ...(steps === undefined ? undefined : { steps }),
        ...(press === undefined ? undefined : { press }),
        ...(dropped === undefined ? undefined : { dropped }),
        ...(revision === undefined ? undefined : { revision }),
        ...(element === undefined ? undefined : { element }),
        ...(repository === undefined ? undefined : { repository }),
        ...(updatedAt === undefined ? undefined : { updatedAt }),
        ...(synced === undefined ? undefined : { synced }),
      };
    })
    .filter(stored);
}

function storedAs(owner: Owner, kept: KeptDraft, entry: StoredDraft): boolean {
  return (
    entry.accountId === owner &&
    Equal.equals(entry.place, kept.place) &&
    entry.text === kept.text &&
    Equal.equals(entry.choices ?? [], kept.choices) &&
    Equal.equals(entry.values ?? [], kept.values) &&
    Equal.equals(entry.steps ?? [], kept.steps ?? []) &&
    entry.press === kept.press &&
    Equal.equals(entry.dropped ?? [], kept.dropped ?? []) &&
    entry.revision === kept.revision &&
    Equal.equals(entry.element, kept.element) &&
    entry.repository === kept.repository &&
    entry.updatedAt === kept.updatedAt &&
    entry.synced === kept.synced
  );
}

function entryOf(
  owner: Owner,
  {
    place,
    text,
    choices,
    values,
    steps = [],
    press,
    dropped = [],
    revision,
    element,
    repository,
    updatedAt,
    synced,
  }: KeptDraft,
): StoredDraft {
  return {
    accountId: owner,
    place,
    text,
    ...(choices.length === 0 ? undefined : { choices }),
    ...(values.length === 0 ? undefined : { values }),
    ...(steps.length === 0 ? undefined : { steps }),
    ...(press === undefined ? undefined : { press }),
    ...(dropped.length === 0 ? undefined : { dropped }),
    ...(revision === undefined ? undefined : { revision }),
    ...(element === undefined ? undefined : { element }),
    ...(repository === undefined ? undefined : { repository }),
    ...(updatedAt === undefined ? undefined : { updatedAt }),
    ...(synced === undefined ? undefined : { synced }),
  };
}

function sameStored(
  owner: Owner,
  one: KeptDraft | undefined,
  other: KeptDraft | undefined,
): boolean {
  if (one === undefined || !stored(one)) return other === undefined || !stored(other);

  return other !== undefined && storedAs(owner, one, entryOf(owner, other));
}

function writeDrafts(owner: Owner, drafts: readonly KeptDraft[]): readonly KeptDraft[] {
  const kept = drafts.filter(stored);

  const standing = readStored().filter(
    (entry) => entry.accountId !== owner || kept.some((draft) => storedAs(owner, draft, entry)),
  );

  const written = kept.flatMap((draft) =>
    standing.some((entry) => storedAs(owner, draft, entry)) ? [] : [entryOf(owner, draft)],
  );

  const entries = [...standing, ...written].slice(-MAX_KEPT);

  if (writeStored(entries)) syncedByOwner.set(owner, storedLast.text);

  return drafts.filter(
    (draft) => !stored(draft) || entries.some((entry) => storedAs(owner, draft, entry)),
  );
}

function withDraft(
  drafts: readonly KeptDraft[],
  place: DraftPlace,
  draft: Draft | KeptDraft,
): readonly KeptDraft[] {
  const others = drafts.filter((kept) => !Equal.equals(kept.place, place));

  return holds(draft) ? [...others, keptAt(draft, place)] : others;
}

function isKept(draft: Draft): draft is KeptDraft {
  return "place" in draft;
}

function keptAt(draft: Draft, place: DraftPlace): KeptDraft {
  return isKept(draft) && Equal.equals(draft.place, place) ? draft : { ...draft, place };
}

type DraftChange =
  | { readonly place: DraftPlace; readonly next: (was: Draft) => Draft }
  | { readonly drop: (place: DraftPlace) => boolean }
  | { readonly store: true }
  | { readonly reread: true }
  | { readonly adopt: Owner }
  | { readonly forget: true };

const STORE: DraftChange = { store: true };

const REREAD: DraftChange = { reread: true };

const FORGET: DraftChange = { forget: true };

interface UnstoredPlace {
  readonly place: DraftPlace;
  readonly was: KeptDraft | undefined;
}

type Unstored = readonly UnstoredPlace[];

const NOTHING_UNSTORED: Unstored = [];

const unstoredByOwner = new Map<Owner, Unstored>();

function unstoredOf(owner: Owner): Unstored {
  return unstoredByOwner.get(owner) ?? NOTHING_UNSTORED;
}

const storeLaterByOwner = new Map<Owner, Rest<Owner>>();

function storeLater(owner: Owner): void {
  const rest =
    storeLaterByOwner.get(owner) ??
    createRest<Owner>(STORE_PAUSE, (resting) => changeDrafts(resting, STORE));

  storeLaterByOwner.set(owner, rest);
  rest.aim(owner);
}

function readBeside(owner: Owner, held: readonly KeptDraft[]): readonly KeptDraft[] {
  const read = readDrafts(owner).map((kept) => {
    const was = held.find((each) => Equal.equals(each.place, kept.place));

    if (was === undefined) return kept;
    const standing = new Set(writtenMarkers(kept.text).map((marker) => marker.name));
    const chipped = new Set(writtenMarkers(was.text).map((marker) => marker.name));

    const names = new Set(
      was.attachments
        .map((file) => file.name)
        .filter((name) => chipped.has(name) && !standing.has(name)),
    );

    const theirs = names.size === 0 ? kept : { ...kept, text: unescapedMarkers(kept.text, names) };

    return Equal.equals({ ...was, attachments: [] }, theirs)
      ? was
      : { ...theirs, attachments: was.attachments };
  });

  const filesAlone = held.flatMap((kept) =>
    kept.attachments.length > 0 && !read.some((each) => Equal.equals(each.place, kept.place))
      ? [{ ...EMPTY_DRAFT, place: kept.place, attachments: kept.attachments }]
      : [],
  );

  return [...filesAlone, ...read];
}

function withUnstored(
  standing: readonly KeptDraft[],
  held: readonly KeptDraft[],
  unstored: Unstored,
): readonly KeptDraft[] {
  return unstored.reduce<readonly KeptDraft[]>(
    (drafts, { place }) =>
      withDraft(drafts, place, held.find((kept) => Equal.equals(kept.place, place)) ?? EMPTY_DRAFT),
    standing,
  );
}

type DraftEdit = Extract<
  DraftChange,
  { readonly place: DraftPlace } | { readonly drop: (place: DraftPlace) => boolean }
>;

function filesGoWith(owner: Owner, theirs: KeptDraft, standing: KeptDraft | undefined): boolean {
  if (!stored(theirs)) return standing === undefined;

  return standing !== undefined && sameStored(owner, theirs, standing);
}

function withFilesOf(
  owner: Owner,
  held: readonly KeptDraft[],
  theirs: readonly KeptDraft[],
): readonly KeptDraft[] {
  const standing = readDrafts(owner);

  return theirs
    .filter((kept) => kept.attachments.length > 0)
    .filter((kept) =>
      filesGoWith(
        owner,
        kept,
        standing.find((each) => Equal.equals(each.place, kept.place)),
      ),
    )
    .reduce<readonly KeptDraft[]>((drafts, { place, attachments }) => {
      const was = drafts.find((kept) => Equal.equals(kept.place, place)) ?? EMPTY_DRAFT;

      return withDraft(drafts, place, { ...was, attachments });
    }, held);
}

let lastStamp = 0;

function stampNow(): number {
  const now = Date.now();
  lastStamp = now > lastStamp ? now : lastStamp + 1;

  return lastStamp;
}

function cloudPlaceOf(place: DraftPlace): ComposerDraftPlace | undefined {
  if (place.kind === DRAFT_PLACE.AGENT) {
    if (place.agentId === "" || place.thread === "") return undefined;

    return place.thread === undefined
      ? { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: place.taskId, agentId: place.agentId }
      : {
          kind: COMPOSER_DRAFT_PLACE.AGENT,
          taskId: place.taskId,
          agentId: place.agentId,
          thread: place.thread,
        };
  }

  if (place.kind === DRAFT_PLACE.INBOX) {
    if (place.agentId === "" || place.itemId === "") return undefined;

    return {
      kind: COMPOSER_DRAFT_PLACE.INBOX,
      taskId: place.taskId,
      agentId: place.agentId,
      itemId: place.itemId,
    };
  }

  if (place.kind === DRAFT_PLACE.SAVED) {
    if (place.agentId === "" || place.thread === "" || place.savedId === "") return undefined;

    return place.thread === undefined
      ? {
          kind: COMPOSER_DRAFT_PLACE.SAVED,
          taskId: place.taskId,
          agentId: place.agentId,
          savedId: place.savedId,
        }
      : {
          kind: COMPOSER_DRAFT_PLACE.SAVED,
          taskId: place.taskId,
          agentId: place.agentId,
          thread: place.thread,
          savedId: place.savedId,
        };
  }

  return undefined;
}

function remotePlaceOf(place: ComposerDraftLiveRow["place"]): CloudDraftPlace | undefined {
  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT) {
    return place.thread === undefined
      ? { kind: DRAFT_PLACE.AGENT, taskId: place.taskId, agentId: place.agentId }
      : {
          kind: DRAFT_PLACE.AGENT,
          taskId: place.taskId,
          agentId: place.agentId,
          thread: place.thread,
        };
  }

  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
    return {
      kind: DRAFT_PLACE.INBOX,
      taskId: place.taskId,
      agentId: place.agentId,
      itemId: place.itemId,
    };
  }

  if (place.kind === COMPOSER_DRAFT_PLACE.SAVED) {
    return place.thread === undefined
      ? {
          kind: DRAFT_PLACE.SAVED,
          taskId: place.taskId,
          agentId: place.agentId,
          savedId: place.savedId,
        }
      : {
          kind: DRAFT_PLACE.SAVED,
          taskId: place.taskId,
          agentId: place.agentId,
          thread: place.thread,
          savedId: place.savedId,
        };
  }

  return undefined;
}

function hasCloudContent(draft: Draft): boolean {
  return (
    draft.text !== "" || holdsPicks(draft) || inlineAttachmentsOf(draft.attachments).length > 0
  );
}

function sameFiles(one: readonly AgentAttachment[], other: readonly AgentAttachment[]): boolean {
  return one.length === other.length && one.every((file, at) => file === other[at]);
}

function sameCloudFields(one: Draft, other: Draft): boolean {
  return (
    one.text === other.text &&
    sameFiles(inlineAttachmentsOf(one.attachments), inlineAttachmentsOf(other.attachments)) &&
    Equal.equals(one.choices, other.choices) &&
    Equal.equals(one.values, other.values) &&
    Equal.equals(one.steps ?? [], other.steps ?? []) &&
    one.press === other.press &&
    one.revision === other.revision
  );
}

interface CloudDraftPut {
  readonly files: readonly ComposerDraftFile[];
  readonly updatedAt: number;
}

const CLOUD_PUT_REFUSAL = {
  FILES_GONE: "files-gone",
} as const;

type CloudPutRefusal = (typeof CLOUD_PUT_REFUSAL)[keyof typeof CLOUD_PUT_REFUSAL];

interface CloudDraftSink {
  readonly workspaceOf: (place: ComposerDraftPlace) => string | undefined;
  readonly put: (
    params: ComposerDraftPutParams,
  ) => Promise<CloudDraftPut | CloudPutRefusal | undefined>;
  readonly remove: (params: ComposerDraftRemoveParams) => Promise<void>;
  readonly file: (params: ComposerDraftFileParams) => Promise<AgentAttachment | undefined>;
}

const cloudSinkByOwner = new Map<Owner, CloudDraftSink>();

const cloudFileIds = new WeakMap<AgentAttachment, string>();

interface CloudFiles {
  readonly listed: readonly string[];
  readonly missing: ReadonlySet<string>;
  readonly boundAt: number;
}

const NO_CLOUD_FILES: CloudFiles = { listed: [], missing: new Set(), boundAt: 0 };

const cloudFilesByOwner = new Map<Owner, Map<string, CloudFiles>>();

function cloudFilesOf(owner: Owner): Map<string, CloudFiles> {
  const standing = cloudFilesByOwner.get(owner);

  if (standing !== undefined) return standing;
  const made = new Map<string, CloudFiles>();
  cloudFilesByOwner.set(owner, made);

  return made;
}

function cloudFilesAt(owner: Owner, placeKey: string): CloudFiles {
  return cloudFilesOf(owner).get(placeKey) ?? NO_CLOUD_FILES;
}

function filesToPut(
  owner: Owner,
  placeKey: string,
  files: readonly AgentAttachment[],
): readonly ComposerDraftFilePut[] {
  const held = files.map((file): ComposerDraftFilePut => {
    const id = cloudFileIds.get(file);

    return id === undefined ? file : { id };
  });

  const named = new Set(
    files.flatMap((file) => Option.toArray(Option.fromUndefinedOr(cloudFileIds.get(file)))),
  );

  const missing = [...cloudFilesAt(owner, placeKey).missing].filter((id) => !named.has(id));

  return [...held, ...missing.map((id) => ({ id }))];
}

function noteCloudFiles(
  owner: Owner,
  placeKey: string,
  sent: readonly ComposerDraftFilePut[],
  written: CloudDraftPut,
  updatedAt: number,
): void {
  const was = cloudFilesAt(owner, placeKey);

  if (written.updatedAt !== updatedAt || updatedAt < was.boundAt) return;

  if (sent.length === written.files.length) {
    for (const [at, file] of sent.entries()) {
      const id = written.files[at]?.id;

      if (id !== undefined && "data" in file) cloudFileIds.set(file, id);
    }
  }

  const listed = written.files.map((file) => file.id);
  const kept = new Set(listed);

  cloudFilesOf(owner).set(placeKey, {
    listed,
    missing: new Set([...was.missing].filter((id) => kept.has(id))),
    boundAt: updatedAt,
  });
}

function forgetCloudFiles(owner: Owner, placeKey: string, files: readonly AgentAttachment[]): void {
  const bound = files.filter((file) => cloudFileIds.has(file));

  for (const file of bound) cloudFileIds.delete(file);

  if (bound.length === 0) cloudFilesOf(owner).delete(placeKey);
}

const pendingCloudByOwner = new Map<Owner, Map<string, ComposerDraftPlace>>();

const cloudSyncLaterByOwner = new Map<Owner, Rest<Owner>>();

const cloudSeenByOwner = new Map<Owner, Set<string>>();

const cloudWorkspaceByOwner = new Map<Owner, Map<string, string>>();

const cloudTombstonesByOwner = new Map<Owner, Map<string, number>>();

const cloudRemovingByOwner = new Map<Owner, Set<string>>();

function pendingCloudOf(owner: Owner): Map<string, ComposerDraftPlace> {
  const standing = pendingCloudByOwner.get(owner);

  if (standing !== undefined) return standing;
  const made = new Map<string, ComposerDraftPlace>();
  pendingCloudByOwner.set(owner, made);

  return made;
}

function tombstonesOf(owner: Owner): Map<string, number> {
  const standing = cloudTombstonesByOwner.get(owner);

  if (standing !== undefined) return standing;
  const made = new Map<string, number>();
  cloudTombstonesByOwner.set(owner, made);

  return made;
}

function workspaceForCloud(owner: Owner, place: ComposerDraftPlace): string | undefined {
  return (
    cloudSinkByOwner.get(owner)?.workspaceOf(place) ??
    cloudWorkspaceByOwner.get(owner)?.get(composerDraftPlaceKey(place))
  );
}

function putParamsOf(
  workspaceId: string,
  place: ComposerDraftPlace,
  draft: KeptDraft,
  updatedAt: number,
  files: readonly ComposerDraftFilePut[] | undefined,
): ComposerDraftPutParams {
  const steps = draft.steps ?? [];

  return {
    workspaceId,
    placeKey: composerDraftPlaceKey(place),
    place,
    text: draft.text.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_TEXT_CHARS),
    choices:
      draft.choices.length === 0 ? null : draft.choices.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_CHOICES),
    values:
      draft.values.length === 0 ? null : draft.values.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_VALUES),
    steps: steps.length === 0 ? null : steps.slice(0, COMPOSER_DRAFT_BOUNDS.MAX_STEPS),
    press: draft.press ?? null,
    revision: draft.revision ?? null,
    ...(files === undefined ? undefined : { files }),
    updatedAt,
  };
}

function markDraftSynced(owner: Owner, place: CloudDraftPlace, updatedAt: number): void {
  const drafts = draftsOf(owner);
  const held = drafts.state;
  const at = held.findIndex((kept) => Equal.equals(kept.place, place));

  if (at === -1) return;
  const current = held[at];

  if (current === undefined || current.updatedAt !== updatedAt || current.synced === true) return;
  const next = held.with(at, { ...current, synced: true });
  drafts.setState(() => next);
  unstoredByOwner.set(owner, unstoredWith(unstoredOf(owner), held, place));
  storeLater(owner);
}

function sendCloudRemove(owner: Owner, place: ComposerDraftPlace, updatedAt: number): void {
  const placeKey = composerDraftPlaceKey(place);
  pendingCloudByOwner.get(owner)?.delete(placeKey);
  tombstonesOf(owner).set(placeKey, updatedAt);
  const sink = cloudSinkByOwner.get(owner);

  if (sink === undefined) return;
  const workspaceId = workspaceForCloud(owner, place);

  if (workspaceId === undefined) return;
  void sink.remove({ workspaceId, placeKey, updatedAt }).catch(() => undefined);
}

function removeStaleCloudRow(owner: Owner, row: ComposerDraftLiveRow, updatedAt: number): void {
  const sink = cloudSinkByOwner.get(owner);

  if (sink === undefined) return;
  const removing = cloudRemovingByOwner.get(owner) ?? new Set<string>();
  cloudRemovingByOwner.set(owner, removing);

  if (removing.has(row.placeKey)) return;
  removing.add(row.placeKey);

  void sink
    .remove({ workspaceId: row.workspaceId, placeKey: row.placeKey, updatedAt })
    .finally(() => removing.delete(row.placeKey));
}

function flushCloudDrafts(owner: Owner): void {
  cloudSyncLaterByOwner.get(owner)?.stop();
  const pending = pendingCloudByOwner.get(owner);

  if (pending === undefined || pending.size === 0) return;
  const places = [...pending.values()];
  pending.clear();

  const sink = cloudSinkByOwner.get(owner);

  if (sink === undefined) return;
  const held = draftsOf(owner).state;

  for (const place of places) {
    const localPlace = remotePlaceOf(place);

    if (localPlace === undefined) continue;
    const kept = held.find((draft) => Equal.equals(draft.place, localPlace));

    if (kept === undefined || !hasCloudContent(kept)) continue;
    const workspaceId = workspaceForCloud(owner, place);

    if (workspaceId === undefined) continue;
    const updatedAt = kept.updatedAt ?? stampNow();
    const placeKey = composerDraftPlaceKey(place);
    const sent = inlineAttachmentsOf(kept.attachments);
    const filesPut = filesToPut(owner, placeKey, sent);
    const params = putParamsOf(workspaceId, place, kept, updatedAt, filesPut);

    void sink
      .put(params)
      .then((written) => {
        if (written === undefined) return;

        if (written === CLOUD_PUT_REFUSAL.FILES_GONE) {
          forgetCloudFiles(owner, placeKey, sent);
          queueCloudPut(owner, place);

          return;
        }

        cloudSeenByOwner.get(owner)?.add(params.placeKey);

        noteCloudFiles(owner, placeKey, filesPut, written, updatedAt);
        markDraftSynced(owner, localPlace, updatedAt);
      })
      .catch(() => undefined);
  }
}

function cloudSyncLater(owner: Owner): void {
  const rest =
    cloudSyncLaterByOwner.get(owner) ??
    createRest<Owner>(CLOUD_SYNC_PAUSE, (resting) => flushCloudDrafts(resting));

  cloudSyncLaterByOwner.set(owner, rest);
  rest.aim(owner);
}

function queueCloudPut(owner: Owner, place: ComposerDraftPlace): void {
  const placeKey = composerDraftPlaceKey(place);
  tombstonesOf(owner).delete(placeKey);
  pendingCloudOf(owner).set(placeKey, place);
  cloudSyncLater(owner);
}

function clearCloudFields(draft: KeptDraft): KeptDraft {
  return {
    ...draft,
    attachments: draft.attachments.filter(isUploadedAttachment),
    text: "",
    choices: [],
    values: [],
    steps: undefined,
    press: undefined,
    revision: undefined,
    updatedAt: undefined,
    synced: undefined,
  };
}

function withCloudRow(
  local: KeptDraft | undefined,
  place: CloudDraftPlace,
  row: ComposerDraftLiveRow,
): KeptDraft {
  const base = local ?? { ...EMPTY_DRAFT, place };

  return {
    ...base,
    place,
    text: row.text,
    choices: row.choices ?? [],
    values: row.values ?? [],
    steps: row.steps ?? undefined,
    press: row.press ?? undefined,
    revision: row.revision ?? undefined,
    updatedAt: row.updatedAt,
    synced: true,
  };
}

function heldCloudFiles(draft: KeptDraft | undefined): Map<string, AgentAttachment> {
  return new Map(
    inlineAttachmentsOf(draft?.attachments ?? NO_FILES).flatMap((file) => {
      const id = cloudFileIds.get(file);

      return id === undefined ? [] : [[id, file] as const];
    }),
  );
}

function laidCloudFiles(
  draft: KeptDraft,
  listed: readonly string[],
  fetched: ReadonlyMap<string, AgentAttachment>,
): readonly MessageAttachment[] {
  const held = heldCloudFiles(draft);
  const named = new Set(listed);

  const laid = listed.flatMap((id) =>
    Option.toArray(Option.fromUndefinedOr(held.get(id) ?? fetched.get(id))),
  );

  const unsent = inlineAttachmentsOf(draft.attachments).filter((file) => {
    const id = cloudFileIds.get(file);

    return id === undefined || !named.has(id);
  });

  return [...laid, ...unsent, ...draft.attachments.filter(isUploadedAttachment)];
}

function withCloudFiles(
  owner: Owner,
  place: CloudDraftPlace,
  draft: KeptDraft,
  row: ComposerDraftLiveRow,
): KeptDraft {
  const listed = (row.files ?? []).map((file) => file.id);
  const held = heldCloudFiles(draft);
  const missing = listed.filter((id) => !held.has(id));

  cloudFilesOf(owner).set(row.placeKey, {
    listed,
    missing: new Set(missing),
    boundAt: row.updatedAt,
  });

  if (missing.length > 0) fetchCloudFiles(owner, place, row, missing);

  const laid = listed.flatMap((id) => Option.toArray(Option.fromUndefinedOr(held.get(id))));
  const attachments = [...laid, ...draft.attachments.filter(isUploadedAttachment)];

  return sameFiles(laid, inlineAttachmentsOf(draft.attachments))
    ? draft
    : { ...draft, attachments };
}

function fetchCloudFiles(
  owner: Owner,
  place: CloudDraftPlace,
  row: ComposerDraftLiveRow,
  missing: readonly string[],
): void {
  const sink = cloudSinkByOwner.get(owner);

  if (sink === undefined) return;

  void Promise.all(
    missing.map((fileId) =>
      sink.file({ workspaceId: row.workspaceId, fileId }).catch(() => undefined),
    ),
  ).then((read) => {
    if (cloudSinkByOwner.get(owner) !== sink) return;
    const files = cloudFilesAt(owner, row.placeKey);

    const fetched = new Map(
      missing.flatMap((id, at) => {
        const bytes = read[at];

        return bytes === undefined || !files.missing.has(id) ? [] : [[id, bytes] as const];
      }),
    );

    if (fetched.size === 0) return;

    for (const [id, bytes] of fetched) cloudFileIds.set(bytes, id);

    cloudFilesOf(owner).set(row.placeKey, {
      ...files,
      missing: new Set([...files.missing].filter((id) => !fetched.has(id))),
    });

    const drafts = draftsOf(owner);
    const held = drafts.state;
    const standing = keptIn(held, place) ?? withCloudRow(undefined, place, row);
    const attachments = laidCloudFiles(standing, files.listed, fetched);
    const next = withDraft(held, place, { ...standing, attachments });
    keepFilesOf(owner, held, next);
    drafts.setState(() => writeDrafts(owner, next));
  });
}

function applyCloudDrafts(owner: Owner, rows: readonly ComposerDraftLiveRow[]): void {
  const drafts = draftsOf(owner);
  const held = drafts.state;
  const previouslySeen = cloudSeenByOwner.get(owner) ?? new Set<string>();
  const nextSeen = new Set<string>();
  const workspaces = cloudWorkspaceByOwner.get(owner) ?? new Map<string, string>();
  cloudWorkspaceByOwner.set(owner, workspaces);
  const tombstones = tombstonesOf(owner);
  const pending = pendingCloudByOwner.get(owner);

  const incomingByKey = new Map<
    string,
    { readonly place: CloudDraftPlace; readonly row: ComposerDraftLiveRow }
  >();

  for (const row of rows) {
    const place = remotePlaceOf(row.place);

    if (place === undefined) continue;
    nextSeen.add(row.placeKey);
    workspaces.set(row.placeKey, row.workspaceId);
    incomingByKey.set(row.placeKey, { place, row });
  }

  for (const key of [...tombstones.keys()]) {
    if (!incomingByKey.has(key)) tombstones.delete(key);
  }

  cloudSeenByOwner.set(owner, nextSeen);

  let next: readonly KeptDraft[] = held;
  let changed = false;

  for (const [placeKey, { place, row }] of incomingByKey) {
    const local = next.find((kept) => Equal.equals(kept.place, place));
    const tombstoneAt = tombstones.get(placeKey) ?? 0;
    const localUpdatedAt = Math.max(local?.updatedAt ?? 0, tombstoneAt);

    if (row.updatedAt > localUpdatedAt) {
      pending?.delete(placeKey);
      tombstones.delete(placeKey);
      const merged = withCloudFiles(owner, place, withCloudRow(local, place, row), row);

      if (local === undefined || !Equal.equals(local, merged)) {
        next = withDraft(next, place, merged);
        changed = true;
      }
    } else if (row.updatedAt <= tombstoneAt) {
      removeStaleCloudRow(owner, row, tombstoneAt);
    } else if (
      local !== undefined &&
      row.updatedAt === (local.updatedAt ?? 0) &&
      local.synced !== true
    ) {
      next = withDraft(next, place, { ...local, synced: true });
      changed = true;
    }
  }

  for (const kept of [...next]) {
    const cloudPlace = cloudPlaceOf(kept.place);

    if (cloudPlace === undefined) continue;
    const placeKey = composerDraftPlaceKey(cloudPlace);

    if (incomingByKey.has(placeKey)) continue;

    if (pending?.has(placeKey) === true) continue;

    if (!previouslySeen.has(placeKey) && kept.synced !== true) continue;

    cloudFilesOf(owner).delete(placeKey);
    const cleared = clearCloudFields(kept);
    next = withDraft(next, kept.place, cleared);
    changed = true;
  }

  if (!changed) return;
  keepFilesOf(owner, held, next);
  drafts.setState(() => writeDrafts(owner, next));
}

function edited(owner: Owner, held: readonly KeptDraft[], edit: DraftEdit): readonly KeptDraft[] {
  if ("drop" in edit) {
    const seen = cloudSeenByOwner.get(owner);

    for (const kept of held) {
      if (!edit.drop(kept.place)) continue;
      const cloudPlace = cloudPlaceOf(kept.place);

      if (cloudPlace === undefined) continue;
      const placeKey = composerDraftPlaceKey(cloudPlace);
      cloudFilesOf(owner).delete(placeKey);

      if (hasCloudContent(kept) || kept.synced === true || seen?.has(placeKey) === true) {
        sendCloudRemove(owner, cloudPlace, stampNow());
      }
    }

    return held.filter((kept) => !edit.drop(kept.place));
  }

  const was = held.find((kept) => Equal.equals(kept.place, edit.place));
  const after = edit.next(was ?? EMPTY_DRAFT);
  const cloudPlace = cloudPlaceOf(edit.place);

  if (cloudPlace === undefined) return withDraft(held, edit.place, after);

  if (sameCloudFields(was ?? EMPTY_DRAFT, after)) {
    const preserved: KeptDraft = {
      ...after,
      place: edit.place,
      ...(was?.updatedAt === undefined ? undefined : { updatedAt: was.updatedAt }),
      ...(was?.synced === undefined ? undefined : { synced: was.synced }),
    };

    return withDraft(held, edit.place, preserved);
  }

  const stamp = stampNow();

  if (hasCloudContent(after)) {
    queueCloudPut(owner, cloudPlace);

    return withDraft(held, edit.place, { ...after, place: edit.place, updatedAt: stamp });
  }

  const placeKey = composerDraftPlaceKey(cloudPlace);

  const known =
    (was !== undefined && (hasCloudContent(was) || was.synced === true)) ||
    cloudSeenByOwner.get(owner)?.has(placeKey) === true;

  if (known) sendCloudRemove(owner, cloudPlace, stamp);
  else pendingCloudByOwner.get(owner)?.delete(placeKey);

  return withDraft(held, edit.place, {
    ...after,
    place: edit.place,
    updatedAt: undefined,
    synced: undefined,
  });
}

function unstoredWith(unstored: Unstored, held: readonly KeptDraft[], place: DraftPlace): Unstored {
  const standing = unstored.find((each) => Equal.equals(each.place, place));

  const was =
    standing === undefined ? held.find((kept) => Equal.equals(kept.place, place)) : standing.was;

  return [...unstored.filter((each) => each !== standing), { place, was }];
}

function unstoredAfter(unstored: Unstored, held: readonly KeptDraft[], edit: DraftEdit): Unstored {
  if (!("drop" in edit)) return unstoredWith(unstored, held, edit.place);

  return held
    .filter((kept) => edit.drop(kept.place))
    .reduce((after, kept) => unstoredWith(after, held, kept.place), unstored);
}

function unstoredBeside(
  owner: Owner,
  unstored: Unstored,
  standing: readonly KeptDraft[],
): Unstored {
  return unstored.filter(({ place, was }) =>
    sameStored(
      owner,
      was,
      standing.find((kept) => Equal.equals(kept.place, place)),
    ),
  );
}

function nothingUnstored(unstored: Unstored): boolean {
  return unstored.length === 0;
}

const draftsByOwner = new Map<Owner, Store<readonly KeptDraft[]>>();

function draftsOf(owner: Owner): Store<readonly KeptDraft[]> {
  const standing = draftsByOwner.get(owner);

  if (standing !== undefined) return standing;
  const made = new Store<readonly KeptDraft[]>(readDrafts(owner));
  draftsByOwner.set(owner, made);

  return made;
}

const NO_FILES: readonly MessageAttachment[] = [];

const placeText = Schema.fromJsonString(draftPlaceSchema);

const encodePlace = Schema.encodeSync(placeText);

const decodePlace = Schema.decodeUnknownOption(placeText);

const filesReadByOwner = new Map<Owner, Set<string>>();

function keptIn(drafts: readonly KeptDraft[], place: DraftPlace): KeptDraft | undefined {
  return drafts.find((kept) => Equal.equals(kept.place, place));
}

function keepFilesOf(owner: Owner, was: readonly KeptDraft[], now: readonly KeptDraft[]): void {
  if (owner === null) return;
  const touched = filesReadByOwner.get(owner);
  const before = new Set(was);
  const after = new Set(now);

  const changed = [
    ...was.filter((kept) => !after.has(kept)),
    ...now.filter((kept) => !before.has(kept)),
  ];

  const seen = new Set<string>();

  for (const { place } of changed) {
    const text = encodePlace(place);

    if (seen.has(text)) continue;
    seen.add(text);
    const then = keptIn(was, place);
    const standing = keptIn(now, place);
    const thenFiles = then?.attachments ?? NO_FILES;
    const files = standing?.attachments ?? NO_FILES;
    const alone = standing !== undefined && !stored(standing);
    const wasAlone = then !== undefined && !stored(then);
    const filesMoved = thenFiles !== files && (thenFiles.length > 0 || files.length > 0);

    if (standing !== undefined && !filesMoved && (files.length === 0 || wasAlone === alone))
      continue;
    touched?.add(text);
    const inline = inlineAttachmentsOf(files);

    void keepDraftFiles(
      owner,
      text,
      inline,
      alone,
      inline.map((file) => cloudFileIds.get(file) ?? null),
    );
  }
}

function withKeptFiles(
  drafts: readonly KeptDraft[],
  place: DraftPlace,
  files: readonly MessageAttachment[],
): readonly KeptDraft[] {
  const was = keptIn(drafts, place);

  if (was !== undefined && was.attachments.length > 0) return drafts;

  return withDraft(drafts, place, { ...(was ?? EMPTY_DRAFT), attachments: files });
}

function readFilesOf(owner: Owner): void {
  if (owner === null || filesReadByOwner.has(owner)) return;
  const touched = new Set<string>();
  filesReadByOwner.set(owner, touched);

  void readDraftFiles(owner).then((entries) => {
    if (filesReadByOwner.get(owner) !== touched) return;
    const drafts = draftsOf(owner);

    const found = entries.flatMap((entry) => {
      if (touched.has(entry.place)) return [];
      const place = decodePlace(entry.place);
      const standing = Option.isSome(place) && keptIn(drafts.state, place.value) !== undefined;

      if (Option.isNone(place) || entry.files.length === 0 || (!standing && !entry.alone)) {
        void keepDraftFiles(owner, entry.place, [], false);

        return [];
      }

      for (const [at, file] of entry.files.entries()) {
        const id = entry.ids[at];

        if (id !== null && id !== undefined) cloudFileIds.set(file, id);
      }

      return [{ place: place.value, files: entry.files }];
    });

    if (found.length === 0) return;

    drafts.setState((held) =>
      found.reduce((laid, { place, files }) => withKeptFiles(laid, place, files), held),
    );
  });
}

function forgetFilesOf(owner: string): void {
  filesReadByOwner.set(owner, new Set());
  cloudFilesByOwner.delete(owner);
  void forgetDraftFiles(owner);
  const drafts = draftsByOwner.get(owner);

  if (drafts === undefined) return;
  drafts.setState((held) =>
    held.flatMap((kept) =>
      kept.attachments.length === 0
        ? [kept]
        : holds({ ...kept, attachments: NO_FILES })
          ? [{ ...kept, attachments: NO_FILES }]
          : [],
    ),
  );
}

const syncedByOwner = new Map<Owner, string | null>();

function storedOver(owner: Owner, held: readonly KeptDraft[], unstored: Unstored): boolean {
  const synced = syncedByOwner.get(owner);

  if (synced === undefined || readKeptText(STORAGE_KEY) !== synced) return false;

  const entries = unstored.reduce<readonly StoredDraft[]>((laid, { place }) => {
    const draft = held.find((kept) => Equal.equals(kept.place, place));

    const at = laid.findIndex(
      (entry) => entry.accountId === owner && Equal.equals(entry.place, place),
    );

    const standing = at === -1 ? undefined : laid[at];

    if (draft !== undefined && standing !== undefined && storedAs(owner, draft, standing)) {
      return laid;
    }

    const without = at === -1 ? laid : laid.toSpliced(at, 1);

    return draft !== undefined && stored(draft) ? [...without, entryOf(owner, draft)] : without;
  }, readStored());

  if (entries.length > MAX_KEPT || !writeStored(entries)) return false;
  syncedByOwner.set(owner, storedLast.text);

  return true;
}

function changeDrafts(owner: Owner, change: DraftChange): void {
  const drafts = draftsOf(owner);
  const held = drafts.state;
  const unstored = unstoredOf(owner);
  const hold = (next: readonly KeptDraft[]) => drafts.setState(() => next);

  if ("drop" in change || "place" in change) {
    const next = edited(owner, held, change);
    keepFilesOf(owner, held, next);
    hold(next);
    unstoredByOwner.set(owner, unstoredAfter(unstored, held, change));
    storeLater(owner);

    return;
  }

  if ("adopt" in change) {
    const next = withFilesOf(owner, held, draftsOf(change.adopt).state);
    keepFilesOf(owner, held, next);
    hold(next);
    filesReadByOwner.set(change.adopt, new Set());
    changeDrafts(change.adopt, FORGET);

    return;
  }

  if ("forget" in change) {
    unstoredByOwner.delete(owner);
    hold(readDrafts(owner));

    return;
  }

  if ("store" in change && nothingUnstored(unstored)) return;

  if ("store" in change && storedOver(owner, held, unstored)) {
    unstoredByOwner.delete(owner);

    return;
  }

  const standing = readBeside(owner, held);
  const writing = "reread" in change ? unstoredBeside(owner, unstored, standing) : unstored;
  unstoredByOwner.delete(owner);
  hold(
    nothingUnstored(writing) ? standing : writeDrafts(owner, withUnstored(standing, held, writing)),
  );
}

const ownerStore = new Store<Owner>(null);

let signedInAs: string | undefined;

const draftsStore = createStore(() => draftsOf(ownerStore.state).state);

function changeOwned(change: DraftChange): void {
  changeDrafts(ownerStore.state, change);
}

interface HeldBeside {
  readonly adopt: (address: string, accountId: string) => void;
  readonly forget: () => void;
}

const HELD_BESIDE: HeldBeside[] = [];

const NO_LINES: readonly never[] = [];

export interface AccountLines<Line> {
  readonly store: ReadonlyStore<readonly Line[]>;
  readonly set: (next: (now: readonly Line[]) => readonly Line[]) => void;
}

export function heldLines<Line>(): AccountLines<Line> {
  const all = new Store<ReadonlyMap<Owner, readonly Line[]>>(new Map());
  HELD_BESIDE.push({
    adopt: (address, accountId) =>
      all.setState((lines) => {
        const theirs = lines.get(address);

        if (theirs === undefined) return lines;
        const moved = new Map(lines).set(accountId, [...(lines.get(accountId) ?? []), ...theirs]);
        moved.delete(address);

        return moved;
      }),
    forget: () => all.setState(() => new Map()),
  });
  const store = createStore((): readonly Line[] => all.state.get(ownerStore.state) ?? NO_LINES);

  return {
    store,
    set: (next) => {
      const owner = ownerStore.state;
      all.setState((lines) => new Map(lines).set(owner, next(lines.get(owner) ?? NO_LINES)));
    },
  };
}

export interface KeptLines<Line, Kept> {
  readonly key: string;
  readonly kept: Schema.Codec<Kept, Kept>;
  readonly toKept: (line: Line) => Kept;
  readonly fromKept: (kept: Kept) => Line;
  readonly idOf: (kept: Kept) => string;
}

const keptRevision = new Store(0);

function rereadKept(): void {
  keptRevision.setState((was) => was + 1);
}

export function keptLines<Line, Kept>(spec: KeptLines<Line, Kept>): AccountLines<Line> {
  const stored = Schema.fromJsonString(
    Schema.Array(Schema.Struct({ accountId: Schema.String, line: spec.kept })),
  );

  const idOf = (line: Line) => spec.idOf(spec.toKept(line));
  const held = new Store<ReadonlyMap<string, Line>>(new Map());
  const unowned = new Store<readonly Line[]>(NO_LINES);
  HELD_BESIDE.push({
    adopt: () => undefined,
    forget: () => {
      held.setState(() => new Map());
      unowned.setState(() => NO_LINES);
    },
  });

  const read = (owner: Owner, lines: ReadonlyMap<string, Line>): readonly Line[] =>
    owner === null
      ? unowned.state
      : readKept(spec.key, stored, [])
          .filter((entry) => entry.accountId === owner)
          .map(({ line: kept }) => {
            const was = lines.get(spec.idOf(kept));

            return was !== undefined && Equal.equals(spec.toKept(was), kept)
              ? was
              : spec.fromKept(kept);
          });

  let last: readonly Line[] = NO_LINES;

  const store = createStore((): readonly Line[] => {
    void keptRevision.state;
    const next = read(ownerStore.state, held.state);

    if (next.length === last.length && next.every((line, at) => line === last[at])) return last;
    last = next;

    return next;
  });

  const set = (change: (now: readonly Line[]) => readonly Line[]): void => {
    const owner = ownerStore.state;

    if (owner === null) {
      unowned.setState(change);

      return;
    }

    const now = store.state;
    const next = change(now);
    const was = new Set(now.map(idOf));
    const changed = new Map(next.map((line) => [idOf(line), line]));
    const all = readKept(spec.key, stored, []);

    const standing = all.flatMap((entry) => {
      if (entry.accountId !== owner) return [entry];
      const id = spec.idOf(entry.line);
      const line = changed.get(id);

      if (line !== undefined) return [{ accountId: owner, line: spec.toKept(line) }];

      return was.has(id) ? [] : [entry];
    });

    const kept = new Set(
      standing.flatMap((entry) => (entry.accountId === owner ? [spec.idOf(entry.line)] : [])),
    );

    const added = next
      .filter((line) => !was.has(idOf(line)) && !kept.has(idOf(line)))
      .map((line) => ({ accountId: owner, line: spec.toKept(line) }));

    writeKept(spec.key, stored, [...standing, ...added]);
    held.setState((lines) => new Map([...lines, ...changed]));
    rereadKept();
  };

  return { store, set };
}

function adoptHeld(address: string, accountId: string): void {
  if (ownerStore.state !== address) return;
  changeDrafts(accountId, { adopt: address });

  for (const held of HELD_BESIDE) held.adopt(address, accountId);
}

function forgetWindow(): void {
  for (const rest of storeLaterByOwner.values()) rest.stop();
  storeLaterByOwner.clear();

  for (const rest of cloudSyncLaterByOwner.values()) rest.stop();
  cloudSyncLaterByOwner.clear();
  pendingCloudByOwner.clear();
  cloudSeenByOwner.clear();
  cloudWorkspaceByOwner.clear();
  cloudTombstonesByOwner.clear();
  cloudRemovingByOwner.clear();
  cloudSinkByOwner.clear();

  for (const owner of draftsByOwner.keys()) changeDrafts(owner, FORGET);
  filesReadByOwner.clear();
  signedInAs = undefined;

  for (const held of HELD_BESIDE) held.forget();
  ownerStore.setState(() => null);
}

function adoptDrafts(address: string, accountId: string): void {
  const entries = readStored();

  if (!entries.some((entry) => entry.accountId === address)) return;

  const moved = entries.map((entry) =>
    entry.accountId === address ? { ...entry, accountId } : entry,
  );

  const latest = moved.filter(
    (entry, at) =>
      entry.accountId !== accountId ||
      !moved
        .slice(at + 1)
        .some((later) => later.accountId === accountId && Equal.equals(later.place, entry.place)),
  );

  writeStored(latest);
}

export function useDraftsOwner(
  account: { readonly id?: string | undefined; readonly email: string } | undefined,
): void {
  const id = account?.id;
  const email = account?.email;
  useLayoutEffect(() => {
    changeOwned(STORE);
    flushCloudDrafts(ownerStore.state);

    if (id !== undefined && email !== undefined) {
      adoptDrafts(email, id);
      adoptHeld(email, id);
      void moveDraftFiles(email, id);
    }

    const owner = id ?? email;

    if (signedInAs !== undefined && owner === undefined) forgetFilesOf(signedInAs);
    signedInAs = owner;
    ownerStore.setState(() => owner ?? null);
    changeOwned(REREAD);
    readFilesOf(ownerStore.state);
  }, [id, email]);
  useEffect(() => {
    const heard = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) changeOwned(REREAD);
      else rereadKept();
    };

    window.addEventListener("storage", heard);

    return () => window.removeEventListener("storage", heard);
  }, []);
  useEffect(() => {
    const store = () => {
      changeOwned(STORE);
      flushCloudDrafts(ownerStore.state);
    };

    const hidden = () => {
      if (document.visibilityState === "hidden") store();
    };

    const leaving = (event: PageTransitionEvent) => {
      store();

      if (!event.persisted) forgetWindow();
    };

    window.addEventListener("focusout", store);
    window.addEventListener("blur", store);
    window.addEventListener("pagehide", leaving);
    document.addEventListener("visibilitychange", hidden);

    return () => {
      window.removeEventListener("focusout", store);
      window.removeEventListener("blur", store);
      window.removeEventListener("pagehide", leaving);
      document.removeEventListener("visibilitychange", hidden);
      store();
    };
  }, []);
}

export function useDraftsCloudSync(
  accountId: string | undefined,
  collections: Pick<TaskListCollections, "agents" | "tasks">,
): void {
  const rows = heldValue(useHeld(composerDraftsQuery(accountId)));
  const putMutation = useMutation(actMutation(ACT_KIND.COMPOSER_DRAFT_PUT));
  const removeMutation = useMutation(actMutation(ACT_KIND.COMPOSER_DRAFT_REMOVE));

  const latest = useRef({
    collections,
    put: putMutation.mutateAsync,
    remove: removeMutation.mutateAsync,
  });

  latest.current = {
    collections,
    put: putMutation.mutateAsync,
    remove: removeMutation.mutateAsync,
  };

  useLayoutEffect(() => {
    if (accountId === undefined) return;

    const sink: CloudDraftSink = {
      workspaceOf: (place) =>
        latest.current.collections.agents.get(place.agentId)?.workspaceId ??
        (place.taskId === null
          ? undefined
          : latest.current.collections.tasks.get(place.taskId)?.workspaceId),
      put: (params) =>
        latest.current.put(params).then(
          (answer) => {
            if (!("failure" in answer)) {
              return { files: answer.draft.files ?? [], updatedAt: answer.draft.updatedAt };
            }

            return answer.failure === AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT
              ? CLOUD_PUT_REFUSAL.FILES_GONE
              : undefined;
          },
          () => undefined,
        ),
      file: (params) =>
        askAct(ACT_KIND.COMPOSER_DRAFT_FILE, params).then(
          (answer) => ("failure" in answer ? undefined : answer),
          () => undefined,
        ),
      remove: (params) =>
        latest.current.remove(params).then(
          () => undefined,
          () => undefined,
        ),
    };

    cloudSinkByOwner.set(accountId, sink);

    return () => {
      flushCloudDrafts(accountId);

      if (cloudSinkByOwner.get(accountId) === sink) cloudSinkByOwner.delete(accountId);
    };
  }, [accountId]);

  useEffect(() => {
    if (accountId === undefined || rows === undefined) return;
    applyCloudDrafts(accountId, rows);
  }, [accountId, rows]);
}

function draftedAgents(drafts: readonly KeptDraft[]): readonly string[] {
  return drafts.flatMap(({ place }) => (place.kind === DRAFT_PLACE.AGENT ? [place.agentId] : []));
}

export interface DraftControl {
  readonly draft: Draft;
  readonly update: (next: (was: Draft) => Draft) => void;
}

function useStoreOnLeave(): void {
  useEffect(
    () => () => {
      changeOwned(STORE);
      flushCloudDrafts(ownerStore.state);
    },
    [],
  );
}

function draftIn(drafts: readonly KeptDraft[], place: DraftPlace): Draft {
  return drafts.find((kept) => Equal.equals(kept.place, place)) ?? EMPTY_DRAFT;
}

export function useDraft(place: DraftPlace): DraftControl {
  const draft = useSelector(draftsStore, (drafts) => draftIn(drafts, place));

  useStoreOnLeave();

  return { draft, update: (next) => changeOwned({ place, next }) };
}

type DraftBeside = Omit<Draft, "text">;

export interface DraftBesideControl {
  readonly draft: DraftBeside;
  readonly now: () => Draft;
  readonly update: (next: (was: Draft) => Draft) => void;
}

type BesideWords = keyof DraftBeside;

const BESIDE_WORDS: Readonly<Record<BesideWords, true>> = {
  attachments: true,
  choices: true,
  values: true,
  steps: true,
  press: true,
  dropped: true,
  revision: true,
  element: true,
  repository: true,
};

function sameBesideWords(one: Draft, other: Draft): boolean {
  if (one === other) return true;
  const fields = EffectRecord.keys(BESIDE_WORDS);

  return fields.every((field) => one[field] === other[field]);
}

export function useDraftBeside(place: DraftPlace): DraftBesideControl {
  const draft = useSelector(draftsStore, (drafts) => draftIn(drafts, place), {
    compare: sameBesideWords,
  });

  useStoreOnLeave();

  return {
    draft,
    now: () => draftIn(draftsStore.state, place),
    update: (next) => changeOwned({ place, next }),
  };
}

export function useKeptDraft(place: DraftPlace | undefined): Draft {
  return useSelector(draftsStore, (drafts) =>
    place === undefined ? EMPTY_DRAFT : draftIn(drafts, place),
  );
}

export function useDraftWords(place: DraftPlace, shown = true): BoxWords {
  const latest = useRef({ place, shown });
  latest.current = { place, shown };

  const [words] = useState<BoxWords>(() => {
    const get = () => {
      const now = latest.current;

      return now.shown ? draftIn(draftsStore.state, now.place).text : "";
    };

    return { get, subscribe: (listener) => draftsStore.subscribe(() => listener(get())) };
  });

  return words;
}

function isNewAgent(kept: KeptDraft): kept is KeptDraft<NewAgentPlace> {
  return kept.place.kind === DRAFT_PLACE.NEW_AGENT;
}

export function useNewAgentDraft(
  taskId: string | undefined,
  draftId: string | undefined,
): KeptDraft<NewAgentPlace> | undefined {
  return useSelector(draftsStore, (drafts) => {
    const onTask = drafts.filter(isNewAgent).filter((kept) => kept.place.taskId === taskId);

    return draftId === undefined
      ? onTask.at(-1)
      : onTask.find((kept) => kept.place.draftId === draftId);
  });
}

function isInbox(kept: KeptDraft): kept is KeptDraft<InboxPlace> {
  return kept.place.kind === DRAFT_PLACE.INBOX;
}

export function holdsPicks(draft: Pick<Draft, "choices" | "values" | "steps" | "press">): boolean {
  return (
    draft.choices.length > 0 ||
    draft.values.length > 0 ||
    (draft.steps ?? []).length > 0 ||
    draft.press !== undefined
  );
}

export function withoutPicks<D extends Draft>(draft: D): D {
  return {
    ...draft,
    choices: [],
    values: [],
    steps: undefined,
    press: undefined,
    revision: undefined,
  };
}

function draftAt<D extends Draft>(draft: D, revision: number | null): D {
  return draft.revision === revision || !holdsPicks(draft) ? draft : withoutPicks(draft);
}

export function draftOfItem<D extends Draft>(
  draft: D,
  item: Pick<InboxItem, "revision" | "status">,
): D {
  return draftAt(draft, item.status === INBOX_STATUS.OPEN ? item.revision : null);
}

export function useInboxItemDrafted(item: Pick<InboxItem, "id" | "revision" | "status">): boolean {
  return useSelector(draftsStore, (drafts) =>
    drafts.some(
      (kept) => isInbox(kept) && kept.place.itemId === item.id && holds(draftOfItem(kept, item)),
    ),
  );
}

export interface InboxRowDraft extends Pick<Draft, "choices" | "values" | "steps" | "press"> {
  readonly itemId: string;
  readonly revision: number | undefined;
  readonly words: boolean;
}

function inboxRowDrafts(drafts: readonly KeptDraft[]): readonly InboxRowDraft[] {
  return drafts.flatMap((kept) =>
    isInbox(kept)
      ? [
          {
            itemId: kept.place.itemId,
            revision: kept.revision,
            words:
              kept.text !== "" || kept.attachments.length > 0 || (kept.dropped ?? []).length > 0,
            choices: kept.choices,
            values: kept.values,
            steps: kept.steps,
            press: kept.press,
          },
        ]
      : [],
  );
}

const NO_ROW_DRAFTS: ReadonlyMap<string, InboxRowDraft> = new Map();

export function useInboxRowDrafts(): ReadonlyMap<string, InboxRowDraft> {
  const last = useRef(NO_ROW_DRAFTS);

  return useSelector(draftsStore, (all) => {
    const drafts = inboxRowDrafts(all);
    const was = last.current;

    const kept = drafts.map((draft): [string, InboxRowDraft] => {
      const held = was.get(draft.itemId);

      return [draft.itemId, held !== undefined && Equal.equals(held, draft) ? held : draft];
    });

    const same = kept.length === was.size && kept.every(([id, draft]) => was.get(id) === draft);

    if (!same) last.current = new Map(kept);

    return last.current;
  });
}

export function picksStandOn(
  revision: number | undefined,
  picks: boolean,
  item: Pick<InboxItem, "revision" | "status">,
): boolean {
  return !picks || revision === (item.status === INBOX_STATUS.OPEN ? item.revision : null);
}

function picksStand(draft: InboxRowDraft, item: Pick<InboxItem, "revision" | "status">): boolean {
  return picksStandOn(draft.revision, holdsPicks(draft), item);
}

export interface InboxDraftStanding {
  readonly place: InboxPlace;
  readonly revision: number | undefined;
  readonly picks: boolean;
}

function inboxDraftStandings(drafts: readonly KeptDraft[]): readonly InboxDraftStanding[] {
  return drafts.flatMap((kept) =>
    isInbox(kept) ? [{ place: kept.place, revision: kept.revision, picks: holdsPicks(kept) }] : [],
  );
}

export function useInboxDraftStandings(): readonly InboxDraftStanding[] {
  return useSelector(draftsStore, inboxDraftStandings, { compare: Equal.equals });
}

export function rowDrafted(
  draft: InboxRowDraft | undefined,
  item: Pick<InboxItem, "revision" | "status">,
): boolean {
  return draft !== undefined && (draft.words || (picksStand(draft, item) && holdsPicks(draft)));
}

export function rowPicks(
  draft: InboxRowDraft | undefined,
  item: Pick<InboxItem, "revision" | "status">,
): InboxRowDraft | undefined {
  return draft === undefined || !picksStand(draft, item) ? undefined : draft;
}

export function useInboxDraftsBeside(taskId: string | null): readonly KeptDraft<InboxPlace>[] {
  const last = useRef<readonly KeptDraft<InboxPlace>[]>([]);

  return useSelector(draftsStore, (drafts) => {
    const found = drafts.filter(isInbox).filter((kept) => kept.place.taskId === taskId);

    const same =
      found.length === last.current.length &&
      found.every((kept, at) => {
        const was = last.current[at];

        return (
          was !== undefined && Equal.equals(kept.place, was.place) && sameBesideWords(kept, was)
        );
      });

    if (!same) last.current = found;

    return last.current;
  });
}

export interface DraftWriter {
  readonly update: (place: DraftPlace, next: (was: Draft) => Draft) => void;
  readonly drop: (drop: (place: DraftPlace) => boolean) => void;
  readonly heldAt: (find: (place: DraftPlace) => boolean) => KeptDraft | undefined;
}

const DRAFT_WRITER: DraftWriter = {
  update: (place, next) => changeOwned({ place, next }),
  drop: (drop) => changeOwned({ drop }),
  heldAt: (find) => draftsStore.state.find((kept) => find(kept.place)),
};

export function useDraftWriter(): DraftWriter {
  useStoreOnLeave();

  return DRAFT_WRITER;
}

export function useThreadDrafted(agentId: string, root: string): boolean {
  return useSelector(draftsStore, (drafts) =>
    drafts.some(
      (kept) =>
        kept.place.kind === DRAFT_PLACE.AGENT &&
        kept.place.agentId === agentId &&
        kept.place.thread === root &&
        holds(kept),
    ),
  );
}

export function useDraftedAgents(): readonly string[] {
  return useSelector(draftsStore, draftedAgents, { compare: Equal.equals });
}

export type AgentDraftPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.AGENT }>;

export type ListedDraftPlace = AgentDraftPlace | InboxPlace;

type CloudDraftPlace = ListedDraftPlace | SavedPlace;

function isListed(kept: KeptDraft): kept is KeptDraft<ListedDraftPlace> {
  return kept.place.kind === DRAFT_PLACE.AGENT || kept.place.kind === DRAFT_PLACE.INBOX;
}

function listedDrafts(drafts: readonly KeptDraft[]): readonly KeptDraft<ListedDraftPlace>[] {
  return drafts.filter(isListed).filter(holds).toReversed();
}

function sameListed<Place extends DraftPlace>(
  one: readonly KeptDraft<Place>[],
  other: readonly KeptDraft<Place>[],
): boolean {
  return one.length === other.length && one.every((kept, at) => kept === other[at]);
}

export function useListedDrafts(): readonly KeptDraft<ListedDraftPlace>[] {
  return useSelector(draftsStore, listedDrafts, { compare: sameListed });
}

function savedPlaceOf(place: AgentDraftPlace, savedId: string): SavedPlace {
  return place.thread === undefined
    ? { kind: DRAFT_PLACE.SAVED, taskId: place.taskId, agentId: place.agentId, savedId }
    : {
        kind: DRAFT_PLACE.SAVED,
        taskId: place.taskId,
        agentId: place.agentId,
        thread: place.thread,
        savedId,
      };
}

function isSavedBeside(place: AgentDraftPlace) {
  return (kept: KeptDraft): kept is KeptDraft<SavedPlace> =>
    kept.place.kind === DRAFT_PLACE.SAVED &&
    kept.place.agentId === place.agentId &&
    kept.place.thread === place.thread &&
    holds(kept);
}

function savedBeside(
  drafts: readonly KeptDraft[],
  place: AgentDraftPlace,
): readonly KeptDraft<SavedPlace>[] {
  return drafts
    .filter(isSavedBeside(place))
    .toSorted((one, other) => (other.updatedAt ?? 0) - (one.updatedAt ?? 0));
}

function movedDraft(draft: Draft): Draft {
  return {
    ...EMPTY_DRAFT,
    text: draft.text,
    attachments: draft.attachments.map((file) => (isUploadedAttachment(file) ? file : { ...file })),
  };
}

const NO_SAVED: readonly KeptDraft<SavedPlace>[] = [];

function filesArrivingAt(place: DraftPlace): boolean {
  const cloud = cloudPlaceOf(place);

  return (
    cloud !== undefined &&
    cloudFilesAt(ownerStore.state, composerDraftPlaceKey(cloud)).missing.size > 0
  );
}

export interface SavedDrafts {
  readonly saved: readonly KeptDraft<SavedPlace>[];
  readonly boxHolds: boolean;
  readonly boxArriving: boolean;
  readonly arriving: (place: SavedPlace) => boolean;
  readonly save: () => void;
  readonly pick: (place: SavedPlace) => void;
}

export function useSavedDrafts(place: AgentDraftPlace | undefined): SavedDrafts {
  const saved = useSelector(
    draftsStore,
    (drafts) => (place === undefined ? NO_SAVED : savedBeside(drafts, place)),
    { compare: sameListed },
  );

  const boxHolds = useSelector(draftsStore, (drafts) =>
    place === undefined ? false : holds(draftIn(drafts, place)),
  );

  const boxArriving = useSelector(draftsStore, () =>
    place === undefined ? false : filesArrivingAt(place),
  );

  useStoreOnLeave();

  return {
    saved,
    boxHolds,
    boxArriving,
    arriving: filesArrivingAt,
    save: () => {
      if (place === undefined || filesArrivingAt(place)) return;
      const box = draftIn(draftsStore.state, place);

      if (!holds(box)) return;
      changeOwned({ place: savedPlaceOf(place, crypto.randomUUID()), next: () => movedDraft(box) });
      changeOwned({ place, next: () => EMPTY_DRAFT });
    },
    pick: (chosen) => {
      if (place === undefined || filesArrivingAt(place) || filesArrivingAt(chosen)) return;
      const picked = keptIn(draftsStore.state, chosen);

      if (picked === undefined) return;
      const box = draftIn(draftsStore.state, place);

      if (holds(box)) changeOwned({ place: chosen, next: () => movedDraft(box) });
      else changeOwned({ drop: (each) => Equal.equals(each, chosen) });
      changeOwned({ place, next: () => movedDraft(picked) });
    },
  };
}
