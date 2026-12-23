import {
  type AgentAttachment,
  DIFF_SIDE,
  inlineAttachmentsOf,
  isUploadedAttachment,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import { composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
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
import { leftAskWords } from "@repo/features/manager-chat-ask";
import { createRest, type Rest } from "@repo/ui";
import { EXCESS_KEYS } from "@repo/wire";
import { batch, createStore, type ReadonlyStore, Store, useSelector } from "@tanstack/react-store";
import { Duration, Record as EffectRecord, Equal, Option, Schema } from "effect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  forgetDraftFiles,
  type KeptDraftFiles,
  keepDraftFiles,
  moveDraftFiles,
  readDraftFiles,
} from "./draft-files.js";
import { readKept, readKeptText, writeKept, writeKeptText } from "./kept-storage.js";
import type { BoxWords } from "./tasks/box-words.js";

const STORAGE_KEY = "app.composerDrafts";

const MAX_KEPT = 200;

const STORE_PAUSE = Duration.millis(300);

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
]);

export type DraftPlace = typeof draftPlaceSchema.Type;

const pageElementSchema = Schema.Struct({
  path: Schema.String,
  quote: Schema.String,
  section: Schema.String,
  words: Schema.optionalKey(Schema.Literal(true)),
});

export type DraftPageElement = typeof pageElementSchema.Type;

const EARLIER_SYNC_KEYS = {
  updatedAt: Schema.optionalKey(Schema.Number),
  synced: Schema.optionalKey(Schema.Literal(true)),
};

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
  ...EARLIER_SYNC_KEYS,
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
      const { steps, press, dropped, revision, element, repository } = rest;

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
    entry.repository === kept.repository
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

function edited(held: readonly KeptDraft[], edit: DraftEdit): readonly KeptDraft[] {
  return "drop" in edit
    ? held.filter((kept) => !edit.drop(kept.place))
    : withDraft(held, edit.place, edit.next(keptIn(held, edit.place) ?? EMPTY_DRAFT));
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

const filesUnkept = new Set<string>();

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
    void keepDraftFiles(owner, text, inlineAttachmentsOf(files), alone).then((wrote) => {
      if (wrote) filesUnkept.delete(text);
      else filesUnkept.add(text);
    });
  }
}

function sameFiles(one: readonly AgentAttachment[], other: readonly AgentAttachment[]): boolean {
  return (
    one.length === other.length &&
    one.every((file, at) => file === other[at] || Equal.equals(file, other[at]))
  );
}

function withKeptFiles(
  drafts: readonly KeptDraft[],
  place: DraftPlace,
  files: readonly AgentAttachment[],
): readonly KeptDraft[] {
  const was = keptIn(drafts, place) ?? EMPTY_DRAFT;

  return sameFiles(inlineAttachmentsOf(was.attachments), files)
    ? drafts
    : withDraft(drafts, place, {
        ...was,
        attachments: [...files, ...was.attachments.filter(isUploadedAttachment)],
      });
}

function layFiles(
  owner: string,
  entries: readonly KeptDraftFiles[],
  touched: ReadonlySet<string>,
  first: boolean,
): void {
  const drafts = draftsOf(owner);
  const held = drafts.state;
  const ours = (place: string) => touched.has(place) || filesUnkept.has(place);
  const listed = new Set(entries.map((entry) => entry.place));

  const gone = held.flatMap(({ place }) => {
    const text = encodePlace(place);

    return listed.has(text) || ours(text) ? [] : [{ place, files: [] }];
  });

  const found = entries.flatMap((entry) => {
    if (ours(entry.place)) return [];
    const place = decodePlace(entry.place);
    const standing = Option.isSome(place) && keptIn(held, place.value) !== undefined;

    if (Option.isNone(place) || entry.files.length === 0 || (!standing && !entry.alone)) {
      if (first) void keepDraftFiles(owner, entry.place, [], false);

      return [];
    }

    return [{ place: place.value, files: entry.files }];
  });

  const next = [...gone, ...found].reduce(
    (laid, { place, files }) => withKeptFiles(laid, place, files),
    held,
  );

  if (next !== held) drafts.setState(() => next);
}

function readFilesOf(owner: Owner): void {
  if (owner === null) return;
  const first = !filesReadByOwner.has(owner);
  const touched = new Set<string>();
  filesReadByOwner.set(owner, touched);

  void readDraftFiles(owner).then((entries) => {
    if (filesReadByOwner.get(owner) !== touched) return;
    batch(() => {
      if (ownerStore.state === owner) catchUp(owner);

      if (entries !== undefined) layFiles(owner, entries, touched, first);
    });
  });
}

function forgetFilesOf(owner: string): void {
  filesReadByOwner.set(owner, new Set());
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

function catchUp(owner: Owner): void {
  if (readKeptText(STORAGE_KEY) !== storedLast.text) changeDrafts(owner, REREAD);
}

function changeDrafts(owner: Owner, change: DraftChange): void {
  if ("drop" in change || "place" in change) catchUp(owner);
  const drafts = draftsOf(owner);
  const held = drafts.state;
  const unstored = unstoredOf(owner);
  const hold = (next: readonly KeptDraft[]) => drafts.setState(() => next);

  if ("drop" in change || "place" in change) {
    const next = edited(held, change);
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

export function keepFirstDrafts(accountId: string, drafts: readonly KeptDraft[]): void {
  if (readStored().some((entry) => entry.accountId === accountId)) return;

  for (const draft of drafts) {
    changeDrafts(accountId, { place: draft.place, next: () => draft });
  }

  changeDrafts(accountId, STORE);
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

    if (!filesReadByOwner.has(ownerStore.state)) readFilesOf(ownerStore.state);
  }, [id, email]);
  useEffect(() => {
    const heard = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) rereadKept();
    };

    const returned = () => {
      if (ownerStore.state === null) catchUp(null);
      else readFilesOf(ownerStore.state);
    };

    window.addEventListener("storage", heard);
    window.addEventListener("focus", returned);

    return () => {
      window.removeEventListener("storage", heard);
      window.removeEventListener("focus", returned);
    };
  }, []);
  useEffect(() => {
    const store = () => changeOwned(STORE);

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

function draftedAgents(drafts: readonly KeptDraft[]): readonly string[] {
  return drafts.flatMap(({ place }) => (place.kind === DRAFT_PLACE.AGENT ? [place.agentId] : []));
}

export interface DraftControl {
  readonly draft: Draft;
  readonly update: (next: (was: Draft) => Draft) => void;
}

function useStoreOnLeave(): void {
  useEffect(() => () => changeOwned(STORE), []);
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

export type PlacedItem = Pick<InboxItem, "id" | "agentId" | "chatThread">;

export function inboxItemPlace(item: PlacedItem, taskId: string | null): DraftPlace {
  return item.chatThread === undefined
    ? { kind: DRAFT_PLACE.INBOX, taskId, agentId: item.agentId, itemId: item.id }
    : { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: item.agentId, thread: item.chatThread };
}

function foldedInto(was: Draft, left: Draft): Draft {
  const words = {
    ...was,
    text: [was.text, left.text].filter((each) => each !== "").join("\n"),
    attachments: [...was.attachments, ...left.attachments],
  };

  return holdsPicks(was) || !holdsPicks(left)
    ? words
    : {
        ...words,
        choices: left.choices,
        values: left.values,
        steps: left.steps,
        press: left.press,
        revision: left.revision,
      };
}

export function foldAskDrafts(items: readonly InboxItem[]): void {
  catchUp(ownerStore.state);

  for (const kept of draftsStore.state) {
    if (!isInbox(kept)) continue;
    const { itemId } = kept.place;
    const item = items.find((each) => each.id === itemId && each.chatThread !== undefined);

    if (item === undefined) continue;
    const standing = draftOfItem(kept, item);
    const left = { ...standing, text: leftAskWords(item, standing.text) };

    if (holds(left)) {
      changeOwned({ place: inboxItemPlace(item, null), next: (was) => foldedInto(was, left) });
    }

    changeOwned({ drop: (place) => Equal.equals(place, kept.place) });
  }
}

export function placeHoldsItem(place: DraftPlace, item: PlacedItem): boolean {
  if (item.chatThread === undefined) {
    return place.kind === DRAFT_PLACE.INBOX && place.itemId === item.id;
  }

  return (
    place.kind === DRAFT_PLACE.AGENT &&
    place.agentId === item.agentId &&
    place.thread === item.chatThread
  );
}

function rowKeyOf(place: DraftPlace): string | undefined {
  if (place.kind === DRAFT_PLACE.INBOX) return composerDraftPlaceKey(place);

  return place.kind === DRAFT_PLACE.AGENT && place.thread !== undefined
    ? composerDraftPlaceKey(place)
    : undefined;
}

export function useInboxItemDrafted(
  item: PlacedItem & Pick<InboxItem, "revision" | "status">,
): boolean {
  return useSelector(draftsStore, (drafts) =>
    drafts.some((kept) => placeHoldsItem(kept.place, item) && holds(draftOfItem(kept, item))),
  );
}

export interface InboxRowDraft extends Pick<Draft, "choices" | "values" | "steps" | "press"> {
  readonly key: string;
  readonly revision: number | undefined;
  readonly words: boolean;
}

export function inboxRowDraftOf(
  drafts: ReadonlyMap<string, InboxRowDraft>,
  item: PlacedItem,
): InboxRowDraft | undefined {
  const key = rowKeyOf(inboxItemPlace(item, null));

  return key === undefined ? undefined : drafts.get(key);
}

function inboxRowDrafts(drafts: readonly KeptDraft[]): readonly InboxRowDraft[] {
  return drafts.flatMap((kept) => {
    const key = rowKeyOf(kept.place);

    return key === undefined
      ? []
      : [
          {
            key,
            revision: kept.revision,
            words:
              kept.text !== "" || kept.attachments.length > 0 || (kept.dropped ?? []).length > 0,
            choices: kept.choices,
            values: kept.values,
            steps: kept.steps,
            press: kept.press,
          },
        ];
  });
}

const NO_ROW_DRAFTS: ReadonlyMap<string, InboxRowDraft> = new Map();

export function useInboxRowDrafts(): ReadonlyMap<string, InboxRowDraft> {
  const last = useRef(NO_ROW_DRAFTS);

  return useSelector(draftsStore, (all) => {
    const drafts = inboxRowDrafts(all);
    const was = last.current;

    const kept = drafts.map((draft): [string, InboxRowDraft] => {
      const held = was.get(draft.key);

      return [draft.key, held !== undefined && Equal.equals(held, draft) ? held : draft];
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

export interface ThreadDraftStanding {
  readonly place: DraftPlace;
  readonly revision: number | undefined;
}

function threadPicksStandings(drafts: readonly KeptDraft[]): readonly ThreadDraftStanding[] {
  return drafts.flatMap((kept) =>
    threadDraft(kept) && holdsPicks(kept) ? [{ place: kept.place, revision: kept.revision }] : [],
  );
}

export function useThreadPicksStandings(): readonly ThreadDraftStanding[] {
  return useSelector(draftsStore, threadPicksStandings, { compare: Equal.equals });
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

function threadDraft(kept: KeptDraft): boolean {
  return kept.place.kind === DRAFT_PLACE.AGENT && kept.place.thread !== undefined;
}

export function useInboxDraftsBeside(taskId: string | null): readonly KeptDraft[] {
  const last = useRef<readonly KeptDraft[]>([]);

  return useSelector(draftsStore, (drafts) => {
    const found = drafts.filter(
      (kept) => (isInbox(kept) && kept.place.taskId === taskId) || threadDraft(kept),
    );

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

type AgentDraftPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.AGENT }>;

export type ListedDraftPlace = AgentDraftPlace | InboxPlace;

function isListed(kept: KeptDraft): kept is KeptDraft<ListedDraftPlace> {
  return kept.place.kind === DRAFT_PLACE.AGENT || kept.place.kind === DRAFT_PLACE.INBOX;
}

function listedDrafts(drafts: readonly KeptDraft[]): readonly KeptDraft<ListedDraftPlace>[] {
  return drafts.filter(isListed).filter(holds).toReversed();
}

function sameListed(
  one: readonly KeptDraft<ListedDraftPlace>[],
  other: readonly KeptDraft<ListedDraftPlace>[],
): boolean {
  return one.length === other.length && one.every((kept, at) => kept === other[at]);
}

export function useListedDrafts(): readonly KeptDraft<ListedDraftPlace>[] {
  return useSelector(draftsStore, listedDrafts, { compare: sameListed });
}
