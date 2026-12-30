import {
  type AgentAttachment,
  DIFF_SIDE,
  inlineAttachmentsOf,
  isUploadedAttachment,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import { DESCRIPTION_COMMENT_SCOPE } from "@repo/features/description-comment-wire";
import { unescapedMarkers, writtenMarkers } from "@repo/features/file-marker";
import { draftHoldsPicks, foldedDraft } from "@repo/features/inbox-draft";
import {
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxFormValue,
  type InboxItem,
  type InboxReplyKind,
  inboxFormValueSchema,
} from "@repo/features/inbox-wire";
import { leftAskWords } from "@repo/features/manager-chat-ask";
import { batch, createStore, type ReadonlyStore, Store } from "@tanstack/store";
import { Duration, Equal, Option, Predicate, Schema } from "effect";

const MAX_KEPT = 200;

const STORE_PAUSE_MS = Duration.toMillis("300 millis");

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

export const storedDraftSchema = Schema.Struct({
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

export type StoredDraft = typeof storedDraftSchema.Type;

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
  readonly updatedAt?: number | undefined;
}

export interface KeptDraft<Place extends DraftPlace = DraftPlace> extends Draft {
  readonly place: Place;
}

export const EMPTY_DRAFT: Draft = { text: "", attachments: [], choices: [], values: [] };

function stored(draft: Draft): boolean {
  return draft.text !== "" || draftHoldsPicks(draft) || (draft.dropped ?? []).length > 0;
}

export function draftHolds(draft: Draft): boolean {
  return stored(draft) || draft.attachments.length > 0;
}

export function draftIn(drafts: readonly KeptDraft[], place: DraftPlace): Draft {
  return keptIn(drafts, place) ?? EMPTY_DRAFT;
}

function keptIn(drafts: readonly KeptDraft[], place: DraftPlace): KeptDraft | undefined {
  return drafts.find((kept) => Equal.equals(kept.place, place));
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
  return draft.revision === revision || !draftHoldsPicks(draft) ? draft : withoutPicks(draft);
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

function latestOf(one: Draft, other: Draft): number | undefined {
  if (one.updatedAt === undefined || other.updatedAt === undefined) {
    return one.updatedAt ?? other.updatedAt;
  }

  return Math.max(one.updatedAt, other.updatedAt);
}

function folded(was: Draft, left: Draft): Draft {
  return { ...foldedDraft(was, left), updatedAt: latestOf(was, left) };
}

const placeText = Schema.fromJsonString(draftPlaceSchema);

export const encodeDraftPlace = Schema.encodeSync(placeText);

export const decodeDraftPlace = Schema.decodeUnknownOption(placeText);

export interface KeptDraftFiles {
  readonly place: string;
  readonly alone: boolean;
  readonly files: readonly AgentAttachment[];
  readonly updatedAt?: number | undefined;
}

type FilesRead = readonly KeptDraftFiles[] | undefined;

interface DraftRest {
  readonly aim: () => void;
  readonly stop: () => void;
}

export interface DraftStorage {
  readonly words: {
    readonly read: () => readonly StoredDraft[];
    readonly write: (entries: readonly StoredDraft[]) => boolean;
  };
  readonly files: {
    readonly keep: (owner: string, kept: KeptDraftFiles) => Promise<boolean>;
    readonly read: (owner: string) => FilesRead | Promise<FilesRead>;
    readonly forget: (owner: string) => Promise<boolean>;
    readonly move: (from: string, to: string) => Promise<boolean>;
  };
  readonly wordsOutliveSignOut: boolean;
  readonly rest: (pauseMs: number, land: () => void) => DraftRest;
}

function draftsStored(entries: readonly StoredDraft[], owner: Owner): readonly KeptDraft[] {
  return entries.flatMap(
    ({ accountId, place, text, choices = [], values = [], ...rest }): readonly KeptDraft[] => {
      if (accountId !== owner) return [];
      const { steps, press, dropped, revision, element, repository, updatedAt } = rest;

      const kept: KeptDraft = {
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
      };

      return stored(kept) ? [kept] : [];
    },
  );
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
    entry.updatedAt === kept.updatedAt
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

function withDraft(
  drafts: readonly KeptDraft[],
  place: DraftPlace,
  draft: Draft | KeptDraft,
): readonly KeptDraft[] {
  const others = drafts.filter((kept) => !Equal.equals(kept.place, place));

  return draftHolds(draft) ? [...others, keptAt(draft, place)] : others;
}

function isKept(draft: Draft): draft is KeptDraft {
  return "place" in draft;
}

function keptAt(draft: Draft, place: DraftPlace): KeptDraft {
  return isKept(draft) && Equal.equals(draft.place, place) ? draft : { ...draft, place };
}

type DraftEdit =
  | { readonly place: DraftPlace; readonly next: (was: Draft) => Draft }
  | { readonly drop: (place: DraftPlace) => boolean };

interface UnstoredPlace {
  readonly place: DraftPlace;
  readonly was: KeptDraft | undefined;
}

type Unstored = readonly UnstoredPlace[];

const NOTHING_UNSTORED: Unstored = [];

function readBeside(stood: readonly KeptDraft[], held: readonly KeptDraft[]): readonly KeptDraft[] {
  const read = stood.map((kept) => {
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

function filesGoWith(owner: Owner, theirs: KeptDraft, standing: KeptDraft | undefined): boolean {
  if (!stored(theirs)) return standing === undefined;

  return standing !== undefined && sameStored(owner, theirs, standing);
}

function withFilesOf(
  owner: Owner,
  standing: readonly KeptDraft[],
  held: readonly KeptDraft[],
  theirs: readonly KeptDraft[],
): readonly KeptDraft[] {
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

const NO_FILES: readonly MessageAttachment[] = [];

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

interface HeldBeside {
  readonly adopt: (address: string, accountId: string) => void;
  readonly forget: () => void;
}

interface DraftsAccount {
  readonly id?: string | undefined;
  readonly email?: string | undefined;
}

export interface ComposerDrafts {
  readonly drafts: ReadonlyStore<readonly KeptDraft[]>;
  readonly rested: ReadonlyStore<readonly KeptDraft[]>;
  readonly owner: ReadonlyStore<Owner>;
  readonly update: (place: DraftPlace, next: (was: Draft) => Draft) => void;
  readonly drop: (drop: (place: DraftPlace) => boolean) => void;
  readonly store: () => void;
  readonly foldAsks: (items: readonly InboxItem[]) => void;
  readonly own: (
    account: DraftsAccount | undefined,
    leaving?: { readonly filesStay: boolean },
  ) => void;
  readonly returned: () => void;
  readonly closed: () => void;
  readonly keepFirst: (accountId: string, drafts: readonly KeptDraft[]) => void;
  readonly beside: (held: HeldBeside) => void;
}

export function composerDrafts(storage: DraftStorage): ComposerDrafts {
  const { words, files } = storage;
  const unstoredByOwner = new Map<Owner, Unstored>();
  const restByOwner = new Map<Owner, DraftRest>();
  const draftsByOwner = new Map<Owner, Store<readonly KeptDraft[]>>();
  const restedByOwner = new Map<Owner, Store<readonly KeptDraft[]>>();
  const filesReadByOwner = new Map<Owner, Set<string>>();
  const syncedByOwner = new Map<Owner, readonly StoredDraft[]>();
  const filesUnkeptByOwner = new Map<Owner, Set<string>>();
  const heldBeside: HeldBeside[] = [];
  const ownerStore = new Store<Owner>(null);
  let signedInAs: string | undefined;
  let seen: readonly StoredDraft[] | undefined;

  const readStored = (): readonly StoredDraft[] => {
    seen = words.read();

    return seen;
  };

  const writeStored = (entries: readonly StoredDraft[]): boolean => {
    if (!words.write(entries)) return false;
    seen = words.read();

    return true;
  };

  const readDrafts = (owner: Owner) => draftsStored(readStored(), owner);

  const draftsOf = (owner: Owner): Store<readonly KeptDraft[]> => {
    const standing = draftsByOwner.get(owner);

    if (standing !== undefined) return standing;
    const made = new Store(readDrafts(owner));
    draftsByOwner.set(owner, made);

    return made;
  };

  const restedOf = (owner: Owner): Store<readonly KeptDraft[]> => {
    const standing = restedByOwner.get(owner);

    if (standing !== undefined) return standing;
    const made = new Store(draftsOf(owner).state);
    restedByOwner.set(owner, made);

    return made;
  };

  const settle = (owner: Owner) => restedOf(owner).setState(() => draftsOf(owner).state);

  const hold = (owner: Owner, next: readonly KeptDraft[]) => {
    draftsOf(owner).setState(() => next);
  };

  const writeDrafts = (owner: Owner, drafts: readonly KeptDraft[]): readonly KeptDraft[] => {
    const kept = drafts.filter(stored);

    const standing = readStored().filter(
      (entry) => entry.accountId !== owner || kept.some((draft) => storedAs(owner, draft, entry)),
    );

    const written = kept.flatMap((draft) =>
      standing.some((entry) => storedAs(owner, draft, entry)) ? [] : [entryOf(owner, draft)],
    );

    const entries = [...standing, ...written]
      .toSorted((one, other) => (one.updatedAt ?? 0) - (other.updatedAt ?? 0))
      .slice(-MAX_KEPT);

    if (writeStored(entries)) syncedByOwner.set(owner, words.read());

    return drafts.filter(
      (draft) => !stored(draft) || entries.some((entry) => storedAs(owner, draft, entry)),
    );
  };

  const storeLater = (owner: Owner) => {
    const rest = restByOwner.get(owner) ?? storage.rest(STORE_PAUSE_MS, () => storeOwned(owner));

    restByOwner.set(owner, rest);
    rest.aim();
  };

  const keepFilesOf = (owner: Owner, was: readonly KeptDraft[], now: readonly KeptDraft[]) => {
    if (owner === null) return;
    const touched = filesReadByOwner.get(owner);
    const unkept = filesUnkeptByOwner.get(owner) ?? new Set<string>();
    filesUnkeptByOwner.set(owner, unkept);
    const before = new Set(was);
    const after = new Set(now);

    const changed = [
      ...was.filter((kept) => !after.has(kept)),
      ...now.filter((kept) => !before.has(kept)),
    ];

    const looked = new Set<string>();

    for (const { place } of changed) {
      const text = encodeDraftPlace(place);

      if (looked.has(text)) continue;
      looked.add(text);
      const then = keptIn(was, place);
      const standing = keptIn(now, place);
      const thenFiles = then?.attachments ?? NO_FILES;
      const held = standing?.attachments ?? NO_FILES;
      const alone = standing !== undefined && !stored(standing);
      const wasAlone = then !== undefined && !stored(then);
      const filesMoved = thenFiles !== held && (thenFiles.length > 0 || held.length > 0);

      if (standing !== undefined && !filesMoved && (held.length === 0 || wasAlone === alone))
        continue;
      touched?.add(text);

      const kept: KeptDraftFiles = {
        place: text,
        files: inlineAttachmentsOf(held),
        alone,
        updatedAt: standing?.updatedAt,
      };

      void files.keep(owner, kept).then((wrote) => {
        if (wrote) unkept.delete(text);
        else unkept.add(text);
      });
    }
  };

  const layFiles = (
    owner: string,
    entries: readonly KeptDraftFiles[],
    touched: ReadonlySet<string>,
    first: boolean,
  ) => {
    const held = draftsOf(owner).state;
    const unkept = filesUnkeptByOwner.get(owner);
    const ours = (place: string) => touched.has(place) || unkept?.has(place) === true;
    const listed = new Set(entries.map((entry) => entry.place));

    const gone = held.flatMap(({ place }) => {
      const text = encodeDraftPlace(place);

      return listed.has(text) || ours(text) ? [] : [{ place, files: [] }];
    });

    const found = entries.flatMap((entry) => {
      if (ours(entry.place)) return [];
      const place = decodeDraftPlace(entry.place);
      const standing = Option.isSome(place) && keptIn(held, place.value) !== undefined;

      if (Option.isNone(place) || entry.files.length === 0 || (!standing && !entry.alone)) {
        if (first) void files.keep(owner, { place: entry.place, files: [], alone: false });

        return [];
      }

      return [{ ...entry, place: place.value }];
    });

    const next = [...gone, ...found].reduce(
      (laid, { place, files }) => withKeptFiles(laid, place, files),
      held,
    );

    if (next === held) return;
    hold(owner, next);
    settle(owner);
  };

  const readFilesOf = (owner: Owner) => {
    if (owner === null) return;
    const first = !filesReadByOwner.has(owner);
    const touched = new Set<string>();
    filesReadByOwner.set(owner, touched);

    const lay = (entries: FilesRead) => {
      if (filesReadByOwner.get(owner) !== touched) return;
      batch(() => {
        if (ownerStore.state === owner) catchUp(owner);

        if (entries !== undefined) layFiles(owner, entries, touched, first);
      });
    };

    const read = files.read(owner);

    if (Predicate.isPromise(read)) void read.then(lay);
    else lay(read);
  };

  const storedOver = (owner: Owner, held: readonly KeptDraft[], unstored: Unstored): boolean => {
    const synced = syncedByOwner.get(owner);

    if (synced === undefined || words.read() !== synced) return false;

    const entries = unstored.reduce<readonly StoredDraft[]>((laid, { place }) => {
      const draft = keptIn(held, place);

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
    syncedByOwner.set(owner, words.read());

    return true;
  };

  const layOver = (owner: Owner, unstoredOver: (standing: readonly KeptDraft[]) => Unstored) => {
    const held = draftsOf(owner).state;
    const standing = readBeside(readDrafts(owner), held);
    const writing = unstoredOver(standing);
    unstoredByOwner.delete(owner);

    if (writing.length === 0) {
      hold(owner, standing);
    } else {
      const laid = withUnstored(standing, held, writing);
      const kept = writeDrafts(owner, laid);
      keepFilesOf(owner, laid, kept);
      hold(owner, kept);
    }

    settle(owner);
  };

  const unstoredOf = (owner: Owner) => unstoredByOwner.get(owner) ?? NOTHING_UNSTORED;

  const reread = (owner: Owner) =>
    layOver(owner, (standing) => unstoredBeside(owner, unstoredOf(owner), standing));

  const catchUp = (owner: Owner) => {
    if (words.read() !== seen) reread(owner);
  };

  const storeOwned = (owner: Owner) => {
    const unstored = unstoredOf(owner);

    if (unstored.length === 0) return;

    if (!storedOver(owner, draftsOf(owner).state, unstored)) {
      layOver(owner, () => unstored);

      return;
    }

    unstoredByOwner.delete(owner);
    settle(owner);
  };

  const edit = (owner: Owner, change: DraftEdit) => {
    catchUp(owner);
    const held = draftsOf(owner).state;
    const next = edited(held, change);
    keepFilesOf(owner, held, next);
    hold(owner, next);
    unstoredByOwner.set(owner, unstoredAfter(unstoredOf(owner), held, change));
    storeLater(owner);
  };

  const forgetHeld = (owner: Owner) => {
    unstoredByOwner.delete(owner);
    hold(owner, readDrafts(owner));
    settle(owner);
  };

  const adopt = (address: string, accountId: string) => {
    const entries = readStored();

    if (entries.some((entry) => entry.accountId === address)) {
      const moved = entries.map((entry) =>
        entry.accountId === address ? { ...entry, accountId } : entry,
      );

      writeStored(
        moved.filter(
          (entry, at) =>
            entry.accountId !== accountId ||
            !moved
              .slice(at + 1)
              .some(
                (later) => later.accountId === accountId && Equal.equals(later.place, entry.place),
              ),
        ),
      );
    }

    if (ownerStore.state === address) {
      const held = draftsOf(accountId).state;

      const next = withFilesOf(accountId, readDrafts(accountId), held, draftsOf(address).state);

      keepFilesOf(accountId, held, next);
      hold(accountId, next);
      filesReadByOwner.set(address, new Set());
      forgetHeld(address);

      for (const lines of heldBeside) lines.adopt(address, accountId);
    }

    void files.move(address, accountId);
  };

  const forgetSignedOut = (accountId: string) => {
    filesReadByOwner.delete(accountId);
    filesUnkeptByOwner.delete(accountId);
    void files.forget(accountId);

    if (!storage.wordsOutliveSignOut) {
      restByOwner.get(accountId)?.stop();
      writeStored(readStored().filter((entry) => entry.accountId !== accountId));
      forgetHeld(accountId);
    }

    hold(
      accountId,
      draftsOf(accountId).state.flatMap((kept) =>
        kept.attachments.length === 0
          ? [kept]
          : stored(kept)
            ? [{ ...kept, attachments: NO_FILES }]
            : [],
      ),
    );
    settle(accountId);
  };

  const owned = (change: DraftEdit) => edit(ownerStore.state, change);

  const drafts = createStore(() => draftsOf(ownerStore.state).state);

  return {
    drafts,
    rested: createStore(() => restedOf(ownerStore.state).state),
    owner: createStore(() => ownerStore.state),
    update: (place, next) => owned({ place, next }),
    drop: (drop) => owned({ drop }),
    store: () => storeOwned(ownerStore.state),
    foldAsks: (items) => {
      catchUp(ownerStore.state);

      for (const kept of draftsOf(ownerStore.state).state) {
        if (kept.place.kind !== DRAFT_PLACE.INBOX) continue;
        const { itemId } = kept.place;
        const item = items.find((each) => each.id === itemId && each.chatThread !== undefined);

        if (item === undefined) continue;
        const standing = draftOfItem(kept, item);
        const left = { ...standing, text: leftAskWords(item, standing.text) };

        if (draftHolds(left)) {
          owned({ place: inboxItemPlace(item, null), next: (was) => folded(was, left) });
        }

        owned({ drop: (place) => Equal.equals(place, kept.place) });
      }
    },
    own: (account, { filesStay } = { filesStay: false }) => {
      const id = account?.id;
      const email = account?.email;
      const owner = id ?? email;
      storeOwned(ownerStore.state);

      if (id !== undefined && email !== undefined) adopt(email, id);

      const adopted = signedInAs === email && id !== undefined;

      if (
        signedInAs !== undefined &&
        signedInAs !== owner &&
        !adopted &&
        !filesStay &&
        (owner === undefined || !storage.wordsOutliveSignOut)
      ) {
        forgetSignedOut(signedInAs);
      }

      signedInAs = owner;
      ownerStore.setState(() => owner ?? null);
      reread(ownerStore.state);

      if (!filesReadByOwner.has(ownerStore.state)) readFilesOf(ownerStore.state);
    },
    returned: () => {
      if (ownerStore.state === null) catchUp(null);
      else readFilesOf(ownerStore.state);
    },
    closed: () => {
      for (const rest of restByOwner.values()) rest.stop();
      restByOwner.clear();

      for (const owner of draftsByOwner.keys()) forgetHeld(owner);
      filesReadByOwner.clear();
      signedInAs = undefined;

      for (const lines of heldBeside) lines.forget();
      ownerStore.setState(() => null);
    },
    keepFirst: (accountId, first) => {
      if (readStored().some((entry) => entry.accountId === accountId)) return;

      for (const draft of first) edit(accountId, { place: draft.place, next: () => draft });
      storeOwned(accountId);
    },
    beside: (held) => {
      heldBeside.push(held);
    },
  };
}
