import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import { AGENT_KIND, type AgentAttachment } from "@repo/features/agent-wire";
import type { ComposerDraftClear } from "@repo/features/composer-draft-clear";
import {
  type AgentDraftPicks,
  type AgentDraftPlace,
  type DraftPicks,
  type InboxDraftPlace,
  inboxDraftClearedFromCloud,
  inboxDraftFromCloud,
  sameInboxCloudContent,
  withLocalAttachmentMarkers,
} from "@repo/features/composer-draft-sync";
import {
  COMPOSER_DRAFT_PLACE,
  type ComposerDraftRow,
  composerDraftPlaceKey,
} from "@repo/features/composer-draft-wire";
import { draftHasContent, type ListedComposerDraft } from "@repo/features/drafts-sent-model";
import { missingWords } from "@repo/features/inbox-ask-words";
import { type InboxFields, type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import {
  answerWithBox,
  EMPTY_INBOX_DRAFT,
  fieldValueOf,
  type InboxDraft,
  inboxMissing,
  inboxThreadSend,
  withChoice,
} from "@repo/features/inbox-draft";
import {
  acknowledgedOnOpen,
  awaitsNod,
  holderTask,
  holderWorkspaceId,
  type InboxAnyHolder,
  type InboxOpened,
  knownAsk,
  nodOnOpen,
  readersItem,
} from "@repo/features/inbox-list-model";
import { INBOX_PUSH_PRESS, type ThreadPushPress } from "@repo/features/inbox-push-wire";
import {
  filesLost,
  UNHEARD_UNDELIVERED,
  type UndeliveredReply,
  undeliveredDraft,
  undeliveredHoldsWords,
  undeliveredOn,
  undeliveredTakenBack,
  withUndelivered,
} from "@repo/features/inbox-undelivered";
import {
  INBOX_ASK,
  INBOX_FIELD,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  openAskOf,
} from "@repo/features/inbox-wire";
import {
  ACKNOWLEDGE_UNTAKEN,
  NOT_ACKNOWLEDGED,
  NOT_RESOLVED,
  RESOLVE_UNTAKEN,
  TOOK_BACK,
  type TookBack,
  untakenSaid,
} from "@repo/features/inbox-write-words";
import {
  INBOX_SENDING,
  type InboxHeldFile,
  type InboxReader,
  type InboxSending,
  inboxRowSendingDrawn,
  inboxSendingDrawn,
  inboxSendingFile,
  inboxSendingFiles,
} from "@repo/features/inbox-writes";
import { leftAskWords } from "@repo/features/manager-chat-ask";
import { ACT_KIND } from "@repo/host/acts";
import { QUEUED_MESSAGE_SEND_KIND } from "@repo/host/app-state";
import {
  selectAccount,
  selectInboxStarts,
  selectQueuedMessageSends,
  selectRefusedMessageSends,
} from "@repo/host/app-state-reads";
import { actRefusalSentence } from "@repo/host/contract";
import {
  BUZZ,
  buzz,
  type HeldValue,
  heldValue,
  SHAKE_UNDO_ACTION,
  useHeldValue,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  clearSentAgentDraft,
  heardDrafts,
  keepDraft,
  keepPicks,
  keepPictures,
  keptDraft,
  keptPicks,
  keptPictures,
  type LocalDraftsSnapshot,
  lapseThreadPicks,
  standingPicks,
  tellThreadBox,
} from "../agents/composer-drafts.js";
import { composerDraftSync } from "../composer-draft-sync.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { keepDraftFiles } from "../kept-draft-files.js";
import { replyLetGo, replyPressed } from "../reply-drawn.js";
import { registerShakeUndo } from "../shake-undo/shake-undo.js";
import { donateManagerSuggestion } from "../share-suggestion.js";
import { type HeldPicture, heldPictureOf } from "../use-attached-pictures.js";
import { useWrite } from "../use-write.js";
import {
  dropUndelivered,
  keepUndelivered,
  settleUndelivered,
  undeliveredLine,
  undeliveredOnItem,
  useUndelivered,
} from "./undelivered.js";
import { useUnsentSends } from "./use-unsent-sends.js";

interface ThreadHeld {
  readonly draft: InboxDraft;
  readonly sending: ReadonlyMap<string, InboxSending>;
  readonly note: string | undefined;
  readonly pressed?: ThreadPushPress;
  readonly asNew?: boolean;
  readonly started?: {
    readonly key: string;
    readonly words: string;
    readonly attachments: readonly AgentAttachment[];
  };
  readonly nodding?: string | undefined;
  readonly startOut?: string | undefined;
  readonly edited?: { readonly key: string; readonly words: string } | undefined;
  readonly taken?: ReadonlySet<string>;
}

const NONE_TAKEN: ReadonlySet<string> = new Set();

const NOTHING_HELD: ThreadHeld = { draft: EMPTY_INBOX_DRAFT, sending: new Map(), note: undefined };

export function refusedWords(failure: AgentCallFailure): string {
  if (failure === AGENT_CALL_FAILURE.NOT_FOUND) return "This agent no longer exists.";

  if (failure === AGENT_CALL_FAILURE.UNANSWERED) return "No answer came back. Try again.";

  return "The message could not be sent. Try again.";
}

export const SETTLE = {
  RESOLVE: { actionName: SHAKE_UNDO_ACTION.RESOLVE, untaken: RESOLVE_UNTAKEN },
  ACKNOWLEDGE: { actionName: SHAKE_UNDO_ACTION.ACKNOWLEDGE, untaken: ACKNOWLEDGE_UNTAKEN },
} as const;

export type Settle = (typeof SETTLE)[keyof typeof SETTLE];

function unreadableNumber(thread: readonly InboxMessage[], draft: InboxDraft): string | undefined {
  const ask = openAskOf(thread)?.ask;

  if (ask === undefined || !knownAsk(ask) || ask.type !== INBOX_ASK.ANSWER) return undefined;

  return ask.fields?.find(
    (field) =>
      field.type === INBOX_FIELD.NUMBER && Predicate.isString(fieldValueOf(draft, field.label)),
  )?.label;
}

function unreadableWords(label: string): string {
  return `Write a number in ${label}.`;
}

function emptyDraft(draft: InboxDraft): boolean {
  return draft.note.trim() === "" && draft.attachments.length === 0;
}

function samePictures(one: readonly AgentAttachment[], other: readonly AgentAttachment[]): boolean {
  return (
    one.length === other.length &&
    one.every((each, at) => each.name === other[at]?.name && each.data === other[at]?.data)
  );
}

interface ReplySent {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly clearsDraft?: ComposerDraftClear | undefined;
}

function sentWords({ text, attachments, answers }: ReplySent): string {
  return JSON.stringify([text, attachments.map(({ name, data }) => [name, data]), answers]);
}

function heardRefusal(cause: unknown): boolean {
  return actRefusalSentence(cause) !== undefined;
}

function pressedDraft(
  thread: readonly InboxMessage[],
  press: ThreadPushPress,
): InboxDraft | undefined {
  if (press.kind === INBOX_PUSH_PRESS.REPLY) return { ...EMPTY_INBOX_DRAFT, note: press.text };
  const asking = openAskOf(thread);

  if (asking?.message.id !== press.messageId || !knownAsk(asking.ask)) return undefined;
  const { ask } = asking;

  if (ask.type !== INBOX_ASK.DECIDE) return undefined;

  return ask.options.some((option) => option.label === press.option)
    ? withChoice(ask, EMPTY_INBOX_DRAFT, press.option)
    : undefined;
}

const threads = new Map<string, HeldValue<ThreadHeld>>();

interface ThreadSends {
  readonly sending: ThreadHeld["sending"];
  readonly taken: ReadonlySet<string>;
}

const sends = heldValue<ReadonlyMap<string, ThreadSends>>(new Map());

const NO_THREAD = heldValue(NOTHING_HELD);

const EMPTY_LOCAL_INBOX_DRAFTS: LocalDraftsSnapshot = { drafts: [], cleared: new Map() };

const inboxDraftMeta = new Map<
  string,
  {
    readonly place: InboxDraftPlace;
    readonly revision?: number | undefined;
    readonly updatedAt: number;
    readonly workspaceId?: string | undefined;
  }
>();

type ThreadPlace = AgentDraftPlace & { readonly thread: string };

type AskPlace = InboxDraftPlace | ThreadPlace;

const askThreads = new Map<string, ThreadPlace>();

const askItems = new Map<string, InboxItem>();

function threadAskOf(item: InboxItem): ThreadPlace | undefined {
  if (item.chatThread === undefined) return undefined;
  askItems.set(item.id, item);
  const kept = askThreads.get(item.id);

  if (kept !== undefined) return kept;

  const place: ThreadPlace = {
    kind: COMPOSER_DRAFT_PLACE.AGENT,
    taskId: null,
    agentId: item.agentId,
    thread: item.chatThread,
  };

  askThreads.set(item.id, place);

  return place;
}

const askDrafts = new Map<
  string,
  {
    readonly words: string;
    readonly pictures: readonly HeldPicture[];
    readonly picked: AgentDraftPicks | undefined;
    readonly draft: InboxDraft;
  }
>();

function threadAskDraft(place: ThreadPlace, item: InboxItem | undefined): InboxDraft {
  const { agentId, thread } = place;
  const words = keptDraft(agentId, thread)?.words ?? "";
  const pictures = keptPictures(agentId, thread);
  const picked = standingPicks(agentId, thread, item);
  const key = composerDraftPlaceKey(place);
  const was = askDrafts.get(key);

  if (
    was !== undefined &&
    was.words === words &&
    was.picked === picked &&
    (was.pictures === pictures || (was.pictures.length === 0 && pictures.length === 0))
  ) {
    return was.draft;
  }

  const draft: InboxDraft = {
    ...EMPTY_INBOX_DRAFT,
    ...picked?.picks,
    note: words,
    attachments: pictures.map((picture) => picture.file),
  };

  askDrafts.set(key, { words, pictures, picked, draft });

  return draft;
}

function picksOf({ choices, values, steps, press }: InboxDraft): DraftPicks {
  return { choices, values, steps, press };
}

function keepAskDraft(place: ThreadPlace, draft: InboxDraft): void {
  const { agentId, thread } = place;
  const was = keptDraft(agentId, thread);

  if ((was?.words ?? "") !== draft.note) {
    keepDraft(
      agentId,
      thread,
      draft.note === "" ? undefined : { words: draft.note, laidFor: was?.laidFor },
    );
  }

  const held = keptPictures(agentId, thread);

  if (
    !samePictures(
      held.map((picture) => picture.file),
      draft.attachments,
    )
  ) {
    keepPictures(
      agentId,
      thread,
      draft.attachments.map(
        (file) => held.find((picture) => picture.file === file) ?? heldPictureOf(file),
      ),
    );
  }

  keepPicks(
    agentId,
    thread,
    inboxDraftHasPicks(draft)
      ? { picks: picksOf(draft), revision: keptPicks(agentId, thread)?.revision }
      : undefined,
  );
  tellThreadBox(agentId, thread);
}

function revisionAt(place: AskPlace): number | undefined {
  return place.kind === COMPOSER_DRAFT_PLACE.AGENT
    ? keptPicks(place.agentId, place.thread)?.revision
    : inboxDraftMeta.get(place.itemId)?.revision;
}

const clearedInboxAt = new Map<string, number>();

const localInboxDrafts = heldValue<LocalDraftsSnapshot>(EMPTY_LOCAL_INBOX_DRAFTS);

const NO_INBOX_DRAFT_AGENTS: ReadonlySet<string> = new Set();

const inboxDraftAgents = heldValue<ReadonlySet<string>>(NO_INBOX_DRAFT_AGENTS);

const keptInboxFiles = new Map<
  string,
  { readonly place: InboxDraftPlace; readonly files: readonly AgentAttachment[] }
>();

function keepInboxFiles(): void {
  const held = new Map<string, readonly AgentAttachment[]>();

  for (const itemId of inboxDraftMeta.keys()) {
    const files = threads.get(itemId)?.read().draft.attachments ?? [];

    if (files.length > 0) held.set(itemId, files);
  }

  for (const [itemId, kept] of keptInboxFiles) {
    if (held.has(itemId)) continue;
    keptInboxFiles.delete(itemId);
    keepDraftFiles(kept.place, [], 0);
  }

  for (const [itemId, files] of held) {
    const meta = inboxDraftMeta.get(itemId);

    if (meta === undefined || keptInboxFiles.get(itemId)?.files === files) continue;
    keptInboxFiles.set(itemId, { place: meta.place, files });
    keepDraftFiles(meta.place, files, meta.updatedAt);
  }
}

export function inboxDraftFiles(itemId: string): readonly AgentAttachment[] {
  return threads.get(itemId)?.read().draft.attachments ?? [];
}

export function restoreKeptInboxFiles(
  place: InboxDraftPlace,
  files: readonly AgentAttachment[],
  updatedAt: number,
): void {
  const own = ownHeldOf(place.itemId);

  if (files.length === 0 || own.read().draft.attachments.length > 0) return;
  keptInboxFiles.set(place.itemId, { place, files });

  if (!inboxDraftMeta.has(place.itemId)) inboxDraftMeta.set(place.itemId, { place, updatedAt });

  holdOwn(place.itemId, (was) => ({
    ...was,
    draft: {
      ...was.draft,
      note: withLocalAttachmentMarkers(
        was.draft.note,
        files.map((file) => file.name),
      ),
      attachments: files,
    },
  }));
  publishLocalInboxDrafts();
  foldAskDraft(place.itemId);
}

function inboxDraftIsEmpty(draft: InboxDraft): boolean {
  return !draftHasContent({
    text: draft.note,
    attachmentCount: draft.attachments.length,
    choices: draft.choices,
    values: draft.values,
    steps: draft.steps,
    press: draft.press,
  });
}

function withoutInboxPicks(draft: InboxDraft): InboxDraft {
  return {
    ...EMPTY_INBOX_DRAFT,
    note: draft.note,
    attachments: draft.attachments,
  };
}

function forgetAskPlace(place: AskPlace): void {
  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT) {
    clearSentAgentDraft(place.agentId, place.thread);

    return;
  }

  inboxDraftMeta.delete(place.itemId);
  clearedInboxAt.set(composerDraftPlaceKey(place), Date.now());
  publishLocalInboxDrafts();
}

function clearAskPlace(place: AskPlace, workspaceId: string | undefined): void {
  forgetAskPlace(place);

  if (workspaceId === undefined) return;

  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT)
    composerDraftSync.clearAgentDraft(workspaceId, place);
  else composerDraftSync.clearInboxDraft(workspaceId, place);
}

function sentAskPlace(place: AskPlace): ComposerDraftClear {
  forgetAskPlace(place);

  return place.kind === COMPOSER_DRAFT_PLACE.AGENT
    ? composerDraftSync.clearAgentDraftOnSend(place)
    : composerDraftSync.clearInboxDraftOnSend(place);
}

function noteAskDraft(
  place: AskPlace,
  draft: InboxDraft,
  revision: number | undefined,
  workspaceId: string | undefined,
): void {
  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT) {
    const picked = inboxDraftHasPicks(draft) ? { picks: picksOf(draft), revision } : undefined;
    keepPicks(place.agentId, place.thread, picked);

    if (workspaceId !== undefined) {
      composerDraftSync.noteAgentDraft(workspaceId, place, draft.note, draft.attachments, picked);
    }

    return;
  }

  inboxDraftMeta.set(place.itemId, { place, revision, updatedAt: Date.now() });
  clearedInboxAt.delete(composerDraftPlaceKey(place));
  publishLocalInboxDrafts();

  if (workspaceId !== undefined) {
    composerDraftSync.noteInboxDraft(workspaceId, place, draft, revision);
  }
}

function syncAskDraftChange(
  place: AskPlace,
  draft: InboxDraft,
  workspaceId: string | undefined,
  revision: number | undefined,
): void {
  if (inboxDraftIsEmpty(draft)) clearAskPlace(place, workspaceId);
  else noteAskDraft(place, draft, revision, workspaceId);
}

function foldAskDraft(itemId: string, known?: string | undefined): void {
  const at = askThreads.get(itemId);
  const item = askItems.get(itemId);
  const meta = inboxDraftMeta.get(itemId);
  const workspaceId = known ?? meta?.workspaceId;

  if (at === undefined || item === undefined || meta === undefined || workspaceId === undefined) {
    return;
  }

  const own = threads.get(itemId);
  const kept = own?.read().draft ?? EMPTY_INBOX_DRAFT;
  const standing = item.status === INBOX_STATUS.OPEN && meta.revision === item.revision;

  const left: InboxDraft = {
    ...(standing ? kept : withoutInboxPicks(kept)),
    note: leftAskWords(item, kept.note),
  };

  const was = threadAskDraft(at, item);
  const takesPicks = !inboxDraftHasPicks(was) && inboxDraftHasPicks(left);

  const folded: InboxDraft = {
    ...(takesPicks ? left : was),
    note: [was.note, left.note].filter((each) => each !== "").join("\n"),
    attachments: [...was.attachments, ...left.attachments],
  };

  if (own !== undefined) own.set({ ...own.read(), draft: EMPTY_INBOX_DRAFT });
  forgetAskPlace(meta.place);

  composerDraftSync.clearInboxDraft(workspaceId, meta.place);

  if (inboxDraftIsEmpty(left)) return;
  keepAskDraft(at, folded);
  noteAskDraft(at, folded, takesPicks ? meta.revision : revisionAt(at), workspaceId);
}

export function placeThreadAsks(
  items: readonly InboxItem[],
  workspaceOf: (agentId: string) => string | undefined,
): void {
  for (const item of items) {
    if (threadAskOf(item) !== undefined) foldAskDraft(item.id, workspaceOf(item.agentId));
  }

  lapseAskPicks(items, workspaceOf);
}

function lapseAskPicks(
  items: readonly InboxItem[],
  workspaceOf: (agentId: string) => string | undefined,
): void {
  for (const { agentId, thread } of lapseThreadPicks(items)) {
    const workspaceId = workspaceOf(agentId);

    if (workspaceId === undefined) continue;

    composerDraftSync.noteAgentDraft(
      workspaceId,
      { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId, thread },
      keptDraft(agentId, thread)?.words ?? "",
      keptPictures(agentId, thread).map((picture) => picture.file),
    );
  }
}

function inboxDraftHasPicks(draft: InboxDraft): boolean {
  return (
    draft.choices.length > 0 ||
    draft.values.some(({ value }) => String(value).trim() !== "") ||
    (draft.steps?.length ?? 0) > 0 ||
    draft.press !== undefined
  );
}

function sameInboxPicks(one: InboxDraft, other: InboxDraft): boolean {
  return (
    one.choices.length === other.choices.length &&
    one.choices.every((choice, index) => choice === other.choices[index]) &&
    one.values.length === other.values.length &&
    one.values.every(
      (entry, index) =>
        entry.label === other.values[index]?.label && entry.value === other.values[index]?.value,
    ) &&
    (one.steps ?? []).length === (other.steps ?? []).length &&
    (one.steps ?? []).every((step, index) => step === other.steps?.[index]) &&
    one.press === other.press
  );
}

function clearAskPicks(
  itemId: string,
  place: AskPlace,
  workspaceId: string | undefined,
  revision: number | undefined,
): void {
  const current = heldNow(itemId).draft;

  if (!inboxDraftHasPicks(current)) return;

  const remaining = withoutInboxPicks(current);
  hold(itemId, (was) => ({ ...was, draft: remaining }));
  syncAskDraftChange(place, remaining, workspaceId, revision);
}

function sameAgents(one: ReadonlySet<string>, other: ReadonlySet<string>): boolean {
  return one.size === other.size && [...one].every((agentId) => other.has(agentId));
}

function publishLocalInboxDrafts(): void {
  const entries: ListedComposerDraft[] = [];

  for (const [itemId, meta] of inboxDraftMeta) {
    const held = threads.get(itemId)?.read().draft;

    if (held === undefined) continue;
    const placeKey = composerDraftPlaceKey(meta.place);

    const draft: ListedComposerDraft = {
      placeKey,
      place: meta.place,
      text: held.note,
      attachmentCount: held.attachments.length,
      choices: held.choices,
      values: held.values,
      ...(held.steps === undefined ? undefined : { steps: held.steps }),
      ...(held.press === undefined ? undefined : { press: held.press }),
      ...(meta.revision === undefined ? undefined : { revision: meta.revision }),
      updatedAt: meta.updatedAt,
    };

    if (draftHasContent(draft)) entries.push(draft);
  }

  keepInboxFiles();
  const drafting = new Set(entries.map((draft) => draft.place.agentId));

  if (!sameAgents(inboxDraftAgents.read(), drafting)) {
    inboxDraftAgents.set(drafting.size === 0 ? NO_INBOX_DRAFT_AGENTS : drafting);
  }

  localInboxDrafts.set(
    entries.length === 0 && clearedInboxAt.size === 0
      ? EMPTY_LOCAL_INBOX_DRAFTS
      : { drafts: entries, cleared: new Map(clearedInboxAt) },
  );
}

export function useLocalInboxDrafts(): LocalDraftsSnapshot {
  return useHeldValue(localInboxDrafts);
}

export const heardLocalInboxDrafts = localInboxDrafts.subscribe;

export const localInboxDraftsNow = localInboxDrafts.read;

export function useLocalInboxDraftAgents(): ReadonlySet<string> {
  return useHeldValue(inboxDraftAgents);
}

export function discardInboxDraft(place: InboxDraftPlace): void {
  const placeKey = composerDraftPlaceKey(place);
  inboxDraftMeta.delete(place.itemId);
  clearedInboxAt.set(placeKey, Date.now());

  holdOwn(place.itemId, (was) => ({ ...was, draft: EMPTY_INBOX_DRAFT, note: undefined }));
  publishLocalInboxDrafts();
}

function ownHeldOf(itemId: string): HeldValue<ThreadHeld> {
  const kept = threads.get(itemId);

  if (kept !== undefined) return kept;
  const made = heldValue(NOTHING_HELD);
  threads.set(itemId, made);

  return made;
}

function holdOwn(itemId: string, change: (was: ThreadHeld) => ThreadHeld): void {
  const own = threads.get(itemId);

  if (own === undefined) return;
  const next = change(own.read());

  if (next !== own.read()) own.set(next);
}

const shownThreads = new Map<string, HeldValue<ThreadHeld>>();

function heldOf(itemId: string): HeldValue<ThreadHeld> {
  const kept = shownThreads.get(itemId);

  if (kept !== undefined) return kept;
  const own = ownHeldOf(itemId);

  let shown:
    | { readonly own: ThreadHeld; readonly draft: InboxDraft; readonly held: ThreadHeld }
    | undefined;

  const read = (): ThreadHeld => {
    const base = own.read();
    const at = askThreads.get(itemId);

    if (at === undefined) return base;
    const draft = threadAskDraft(at, askItems.get(itemId));

    if (shown?.own === base && shown.draft === draft) return shown.held;
    shown = { own: base, draft, held: { ...base, draft } };

    return shown.held;
  };

  const made: HeldValue<ThreadHeld> = {
    subscribe: (listener) => {
      const ownGone = own.subscribe(listener);
      const draftsGone = heardDrafts(listener);

      return () => {
        ownGone();
        draftsGone();
      };
    },
    tell: own.tell,
    read,
    set: (next) => {
      const at = askThreads.get(itemId);

      if (at === undefined) {
        own.set(next);

        return;
      }

      if (next.draft !== read().draft) keepAskDraft(at, next.draft);
      own.set({ ...next, draft: own.read().draft });
    },
  };

  shownThreads.set(itemId, made);

  return made;
}

function answerOut(
  held: {
    readonly sending: ThreadHeld["sending"];
    readonly taken?: ThreadHeld["taken"] | undefined;
  },
  askId: string,
): boolean {
  return [...held.sending].some(
    ([key, sending]) =>
      sending.kind === INBOX_SENDING.REPLY &&
      sending.answers?.ask === askId &&
      held.taken?.has(key) !== true,
  );
}

function dropAnswersTo(itemId: string, askId: string | undefined): void {
  if (askId === undefined) return;

  for (const line of undeliveredOnItem(itemId)) {
    if (line.answers?.ask === askId && !undeliveredHoldsWords(line)) dropUndelivered(line.key);
  }
}

function heldNow(itemId: string): ThreadHeld {
  return threads.has(itemId) || askThreads.has(itemId) ? heldOf(itemId).read() : NOTHING_HELD;
}

export function pendingThreadFile(
  itemId: string,
  attachmentId: string,
  thread: readonly InboxMessage[] | undefined,
): InboxHeldFile | undefined {
  const sending = heldNow(itemId).sending.values();

  const undelivered = undeliveredOnItem(itemId).map(
    (line): InboxSending => ({
      kind: INBOX_SENDING.REPLY,
      key: line.key,
      text: line.text,
      files: inboxSendingFiles(line.key, line.attachments),
      at: line.at,
    }),
  );

  return inboxSendingFile([...sending, ...undelivered], attachmentId, thread);
}

function hold(itemId: string, change: (was: ThreadHeld) => ThreadHeld): void {
  const thread = heldOf(itemId);
  const was = thread.read();
  const next = change(was);
  thread.set(next);

  if (next.sending === was.sending && next.taken === was.taken) return;
  const out = sends.read();

  if (next.sending.size === 0) {
    if (!out.has(itemId)) return;
    const rest = new Map(out);
    rest.delete(itemId);
    sends.set(rest);

    return;
  }

  sends.set(new Map(out).set(itemId, { sending: next.sending, taken: next.taken ?? NONE_TAKEN }));
}

function letGoCarriedCloses(items: readonly Pick<InboxItem, "id" | "status">[]): void {
  const carried = items.filter(
    (item) =>
      item.status !== INBOX_STATUS.OPEN &&
      [...(sends.read().get(item.id)?.sending.values() ?? [])].some(
        (sending) => sending.kind === INBOX_SENDING.CLOSE,
      ),
  );

  for (const item of carried) {
    hold(item.id, (was) => ({
      ...was,
      sending: new Map(
        [...was.sending].filter(([, sending]) => sending.kind !== INBOX_SENDING.CLOSE),
      ),
    }));
  }
}

function letGoCloses(itemId: string): void {
  if (!threads.has(itemId)) return;
  hold(itemId, (was) => ({
    ...was,
    sending: new Map(
      [...was.sending].filter(([, sending]) => sending.kind !== INBOX_SENDING.CLOSE),
    ),
  }));
}

export function pressFromNotification(press: ThreadPushPress): void {
  hold(press.itemId, (was) => ({ ...was, pressed: press }));
}

export function applyRemoteInboxDraft(
  itemId: string,
  row: ComposerDraftRow,
  files?: readonly AgentAttachment[],
): void {
  if (row.place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
    inboxDraftMeta.set(itemId, {
      place: row.place,
      revision: row.revision ?? undefined,
      updatedAt: row.updatedAt,
      workspaceId: row.workspaceId,
    });
    clearedInboxAt.delete(composerDraftPlaceKey(row.place));
  }

  ownHeldOf(itemId);
  holdOwn(itemId, (was) => {
    const next = inboxDraftFromCloud(row, files ?? was.draft.attachments);

    return sameInboxCloudContent(was.draft, next) ? was : { ...was, draft: next };
  });
  publishLocalInboxDrafts();
  foldAskDraft(itemId);
}

export function clearRemoteInboxDraft(itemId: string): void {
  holdOwn(itemId, (was) => {
    const next = inboxDraftClearedFromCloud([]);

    return sameInboxCloudContent(was.draft, next) ? was : { ...was, draft: next };
  });
  publishLocalInboxDrafts();
}

export function clearInboxDraftsOnSignOut(): void {
  askThreads.clear();
  askItems.clear();
  askDrafts.clear();

  for (const thread of threads.values()) thread.set(NOTHING_HELD);
  threads.clear();
  shownThreads.clear();
  inboxDraftMeta.clear();
  clearedInboxAt.clear();
  keptInboxFiles.clear();
  inboxDraftAgents.set(NO_INBOX_DRAFT_AGENTS);
  localInboxDrafts.set(EMPTY_LOCAL_INBOX_DRAFTS);
  sends.set(new Map());
  refusedMessagesKept.clear();
}

function useReader(): InboxReader | undefined {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });

  return useMemo(
    () =>
      account?.status === ACCOUNT_STATUS.SIGNED_IN && account.id !== undefined
        ? { userId: account.id, name: account.name ?? account.email }
        : undefined,
    [account],
  );
}

export function useSendsDrawnOnRows<Group extends { readonly items: readonly InboxRow[] }>(
  groups: readonly Group[],
): readonly Group[] {
  const store = useHeldValue(sends);
  const starts = useStartsOut();
  const reader = useReader();
  useEffect(() => {
    const items = groups.flatMap((group) => group.items);
    letGoCarriedCloses(items);
    settleUndelivered(items.map((row) => ({ id: row.id, thread: row.digest.tail })));
  }, [groups]);

  return useMemo(() => {
    if (store.size === 0 && starts.size === 0) return groups;

    return groups.map((group) => {
      if (!group.items.some((item) => sendingOn(store, starts, item.id).length > 0)) return group;

      return {
        ...group,
        items: group.items.map((row) => {
          const sending = sendingOn(store, starts, row.id);

          return sending.length === 0
            ? row
            : inboxRowSendingDrawn(row, sending, store.get(row.id)?.taken ?? NONE_TAKEN, reader);
        }),
      };
    });
  }, [groups, store, starts, reader]);
}

type StartSending = Extract<InboxSending, { readonly kind: typeof INBOX_SENDING.REPLY }>;

const NO_STARTS: ReadonlyMap<string, readonly StartSending[]> = new Map();

function useStartsOut(): ReadonlyMap<string, readonly StartSending[]> {
  const { data } = useQuery({ ...appStateQuery, select: selectInboxStarts });

  return useMemo(() => {
    const starts = data?.starts ?? [];

    if (starts.length === 0) return NO_STARTS;
    const byItem = new Map<string, StartSending[]>();

    for (const { itemId, key, text, attachments, at } of starts) {
      const sending: StartSending = {
        kind: INBOX_SENDING.REPLY,
        key,
        text,
        files: inboxSendingFiles(key, attachments),
        at,
      };

      byItem.set(itemId, [...(byItem.get(itemId) ?? []), sending]);
    }

    return byItem;
  }, [data]);
}

const refusedStartsKept = new Set<string>();

export function useRefusedStartsKept(): void {
  const { data } = useQuery({ ...appStateQuery, select: selectInboxStarts });
  const refused = data?.refused;
  const readerId = useReader()?.userId;

  useEffect(() => {
    if (readerId === undefined) return;

    for (const { key, itemId, taskId, text, attachments, at, failure } of refused ?? []) {
      if (refusedStartsKept.has(key)) continue;
      refusedStartsKept.add(key);
      keepUndelivered(readerId, {
        key,
        taskId,
        itemId,
        text,
        attachments,
        files: attachments.length,
        at,
        why: refusedWords(failure),
        startsThread: true,
      });
    }
  }, [readerId, refused]);
}

const refusedMessagesKept = new Set<string>();

export function useRefusedMessagesKept(): void {
  const { data: refused } = useQuery({ ...appStateQuery, select: selectRefusedMessageSends });
  const readerId = useReader()?.userId;

  useEffect(() => {
    const active = new Set((refused ?? []).map((send) => send.key));

    for (const seen of refusedMessagesKept) {
      if (!active.has(seen)) refusedMessagesKept.delete(seen);
    }

    if (readerId === undefined) return;

    for (const send of refused ?? []) {
      if (send.kind !== QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE) continue;

      if (refusedMessagesKept.has(send.key)) continue;
      refusedMessagesKept.add(send.key);
      keepUndelivered(readerId, {
        key: send.key,
        taskId: send.taskId,
        itemId: send.itemId,
        text: send.text,
        attachments: [],
        files: 0,
        ...(send.answers === undefined ? undefined : { answers: send.answers }),
        ...(send.revision === undefined ? undefined : { revision: send.revision }),
        at: send.at,
        why: refusedWords(send.failure),
        failed: {
          failure: send.failure,
          ...(send.cause === undefined ? undefined : { cause: send.cause }),
        },
      });
    }
  }, [readerId, refused]);
}

function sendingOn(
  store: ReturnType<typeof sends.read>,
  starts: ReadonlyMap<string, readonly InboxSending[]>,
  itemId: string,
): readonly InboxSending[] {
  const held = store.get(itemId)?.sending;
  const started = starts.get(itemId) ?? [];

  return held === undefined ? started : [...held.values(), ...started];
}

export function useSendsDrawn<Group extends { readonly items: readonly InboxItem[] }>(
  groups: readonly Group[],
): readonly Group[] {
  const store = useHeldValue(sends);
  const starts = useStartsOut();
  const reader = useReader();
  useEffect(() => {
    const items = groups.flatMap((group) => group.items);
    letGoCarriedCloses(items);
    settleUndelivered(items);
  }, [groups]);

  return useMemo(() => {
    if (store.size === 0 && starts.size === 0) return groups;

    return groups.map((group) => {
      if (!group.items.some((item) => sendingOn(store, starts, item.id).length > 0)) return group;

      return {
        ...group,
        items: group.items.map((item) => {
          const sending = sendingOn(store, starts, item.id);

          return sending.length === 0 ? item : inboxSendingDrawn(item, sending, reader);
        }),
      };
    });
  }, [groups, store, starts, reader]);
}

export interface UndeliveredShown {
  readonly item: InboxItem;
  readonly lines: readonly UndeliveredReply[];
}

export function useUndeliveredShown(item: InboxItem): UndeliveredShown {
  const reader = useReader();
  const all = useUndelivered(reader?.userId);
  const thread = heldOf(item.id);
  const sending = useHeldValue(thread, (held) => held.sending);
  const startOut = useHeldValue(thread, (held) => held.startOut);
  const started = useStartsOut().get(item.id);
  const { queued: queuedSends } = useUnsentSends();

  return useMemo(() => {
    const out = (key: string) =>
      sending.has(key) ||
      startOut === key ||
      started?.some((each) => each.key === key) === true ||
      queuedSends.some((each) => each.key === key) ||
      (item.thread ?? []).some(({ id, clientKey }) => id === key || clientKey === key);

    const lines = undeliveredOn(all, item.id, out);

    return { item: withUndelivered(item, lines, reader), lines };
  }, [item, all, sending, startOut, started, queuedSends, reader]);
}

export interface SettledThread {
  readonly item: InboxFields;
  readonly key: string;
}

function tookBack(
  answer: { readonly outcome: TookBack } | { readonly failure: unknown },
): TookBack {
  return "failure" in answer ? TOOK_BACK.UNREACHED : answer.outcome;
}

export function useSettleUndo(): (threads: readonly SettledThread[], settle: Settle) => () => void {
  const acts = useHostActs();
  const write = useWrite();

  return useCallback(
    (threads, settle) => {
      const takeBack = () => {
        for (const { item } of threads) letGoCloses(item.id);
        let unreached = threads;
        let answered: readonly TookBack[] = [];
        void write(
          () =>
            Promise.all(
              unreached.map(({ item, key }) =>
                Promise.resolve(
                  acts[ACT_KIND.AGENTS_INBOX_TAKE_BACK]({ itemId: item.id, clientKey: key }),
                ).then(tookBack, () => TOOK_BACK.UNREACHED),
              ),
            ).then((outcomes) => {
              unreached = unreached.filter((_, at) => outcomes[at] === TOOK_BACK.UNREACHED);
              const seen = [...answered, ...outcomes];
              answered = seen.filter((outcome) => outcome !== TOOK_BACK.UNREACHED);

              return seen;
            }),
          {
            refused: (outcomes) => untakenSaid(outcomes, settle.untaken),
            unanswered: settle.untaken.unreached,
            retry: (outcomes) => outcomes.includes(TOOK_BACK.UNREACHED),
            went: BUZZ.SUCCESS,
          },
        );
      };

      return registerShakeUndo(settle.actionName, takeBack);
    },
    [acts, write],
  );
}

export interface ThreadDraftShown {
  readonly draft: InboxDraft;
  readonly answerReady: boolean;
  readonly nods: boolean;
}

export interface ThreadAnswer {
  readonly itemId: string;
  readonly shownWith: (draft: InboxDraft) => Omit<ThreadDraftShown, "draft">;
  readonly onDraft: (draft: InboxDraft | ((now: InboxDraft) => InboxDraft)) => void;
  readonly note: string | undefined;
  readonly send: (pressed?: InboxDraft) => boolean;
  readonly sendAnswer: (answer: InboxDraft) => boolean;
  readonly answering: (askId: string) => boolean;
  readonly sendPick: (answer: InboxDraft) => boolean;
  readonly resolve: () => void;
  readonly acknowledge: () => void;
  readonly asNew: boolean;
  readonly setAsNew: (asNew: boolean) => void;
  readonly sendTyped: (typed: string) => boolean;
  readonly retryUndelivered: (key: string) => void;
  readonly editUndelivered: (key: string) => void;
  readonly deleteUndelivered: (key: string) => void;
}

const starting = new Set<string>();

export function useThreadAnswer(
  listed: {
    readonly holder: InboxAnyHolder;
    readonly item: InboxItem;
    readonly reading?: true;
    readonly glance?: true;
  },
  readerId: string | undefined,
  onStarted?: (itemId: string) => void,
): ThreadAnswer {
  const acts = useHostActs();
  const queryClient = useQueryClient();
  const write = useWrite();
  const settled = useSettleUndo();
  const { item } = listed;
  const itemId = item.id;
  const threadPlace = threadAskOf(item);
  const holding = heldOf(itemId);
  const note = useHeldValue(holding, (held) => held.note);
  const asNew = useHeldValue(holding, (held) => held.asNew === true);
  const nodding = useHeldValue(holding, (held) => held.nodding);
  const notified = useHeldValue(holding, (held) => held.pressed);
  const sendingNow = useHeldValue(holding, (held) => held.sending);
  const thread = item.thread ?? [];
  const readers = readersItem(item, readerId);
  const reading = listed.reading === true;
  const glance = listed.glance === true;
  const workspaceId = holderWorkspaceId(listed.holder);
  const taskId = holderTask(listed.holder)?.id ?? null;

  const inboxPlace = useMemo(
    (): InboxDraftPlace => ({
      kind: COMPOSER_DRAFT_PLACE.INBOX,
      taskId,
      agentId: item.agentId,
      itemId,
    }),
    [taskId, item.agentId, itemId],
  );

  const draftPlace: AskPlace = threadPlace ?? inboxPlace;

  useEffect(() => {
    if (threadPlace === undefined) return;
    foldAskDraft(itemId, workspaceId);
    lapseAskPicks([item], () => workspaceId);
  }, [itemId, threadPlace, workspaceId, item]);

  useEffect(
    () => () =>
      threadPlace === undefined
        ? composerDraftSync.flushInboxDraft(itemId)
        : composerDraftSync.flushAgentDraft(threadPlace.agentId, threadPlace.thread),
    [itemId, threadPlace],
  );

  const onDraft = useCallback(
    (next: InboxDraft | ((now: InboxDraft) => InboxDraft)) => {
      let prevDraft: InboxDraft | undefined;
      let nextDraft: InboxDraft | undefined;
      const prevRevision = revisionAt(draftPlace);
      const picksLapsed = prevRevision !== undefined && prevRevision !== item.revision;

      hold(itemId, (was) => {
        prevDraft = was.draft;
        const rawNext = Predicate.isFunction(next) ? next(was.draft) : next;

        nextDraft =
          picksLapsed && sameInboxPicks(was.draft, rawNext) ? withoutInboxPicks(rawNext) : rawNext;

        return {
          ...was,
          draft: nextDraft,
          note: undefined,
        };
      });

      if (nextDraft !== undefined && prevDraft !== undefined) {
        const nextRevision = !inboxDraftHasPicks(nextDraft)
          ? undefined
          : sameInboxPicks(prevDraft, nextDraft)
            ? prevRevision
            : item.revision;

        noteAskDraft(
          draftPlace,
          nextDraft,
          nextRevision,
          sameInboxCloudContent(prevDraft, nextDraft) ? undefined : workspaceId,
        );
      }
    },
    [itemId, item.revision, workspaceId, draftPlace],
  );

  const refuse = (key: string, sent: InboxDraft, words: string) => {
    hold(itemId, (was) => {
      const sending = new Map(was.sending);
      sending.delete(key);

      const typed = emptyDraft(was.draft) ? sent : was.draft;

      return { ...was, draft: typed, sending, note: words };
    });
  };

  const isQueued = (key: string): boolean => {
    const state = queryClient.getQueryData(appStateQuery.queryKey);

    return state !== undefined && selectQueuedMessageSends(state).some((each) => each.key === key);
  };

  const undelivered = (
    line: Omit<UndeliveredReply, "why">,
    words: string,
    heard: boolean,
    failed?: UndeliveredReply["failed"],
  ) => {
    replyLetGo(line.key);
    hold(itemId, (was) => {
      const sending = new Map(was.sending);
      sending.delete(line.key);

      return { ...was, sending, note: heard ? words : was.note };
    });

    if (!heard && isQueued(line.key)) return;

    if (readerId !== undefined)
      keepUndelivered(readerId, {
        ...line,
        why: heard ? words : UNHEARD_UNDELIVERED,
        ...(failed === undefined ? undefined : { failed }),
      });
  };

  const donateThreadManager = () => {
    if (!("agent" in listed.holder) || listed.holder.agent.kind !== AGENT_KIND.MANAGER) return;
    const { agent } = listed.holder;
    donateManagerSuggestion({
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      name: agent.name,
      face: agent.face,
    });
  };

  const sendReply = (sent: ReplySent, key: string, at: number, onAccepted?: () => void) => {
    replyPressed(key, sent.attachments.length > 0);
    hold(itemId, (was) => ({
      ...was,
      note: undefined,
      sending: new Map(was.sending).set(key, {
        kind: INBOX_SENDING.REPLY,
        key,
        text: sent.text,
        answers: sent.answers,
        files: inboxSendingFiles(key, sent.attachments),
        revision: sent.revision,
        at,
      }),
    }));

    const line = {
      key,
      taskId: holderTask(listed.holder)?.id ?? null,
      itemId,
      text: sent.text,
      attachments: sent.attachments,
      files: sent.attachments.length,
      answers: sent.answers,
      revision: sent.revision,
      clearsDraft: sent.clearsDraft,
      at,
    };

    let heard = true;
    let failed: UndeliveredReply["failed"];
    write(
      () =>
        acts[ACT_KIND.AGENTS_INBOX_MESSAGE]({
          itemId,
          text: sent.text,
          ...(sent.attachments.length === 0 ? undefined : { attachments: [...sent.attachments] }),
          ...(sent.answers === undefined ? undefined : { answers: sent.answers }),
          ...(sent.revision === undefined ? undefined : { revision: sent.revision }),
          ...(sent.clearsDraft === undefined ? undefined : { clearsDraft: sent.clearsDraft }),
          clientKey: key,
        }).then(
          (answer) => {
            if ("failure" in answer) {
              heard = answer.failure !== AGENT_CALL_FAILURE.UNANSWERED;
              failed = {
                failure: answer.failure,
                ...(answer.cause === undefined ? undefined : { cause: answer.cause }),
              };
            } else {
              heard = true;
              failed = undefined;
            }

            return answer;
          },
          (cause: unknown) => {
            heard = heardRefusal(cause);
            failed = undefined;
            throw cause;
          },
        ),
      {
        refused: (answer) => ("failure" in answer ? refusedWords(answer.failure) : undefined),
        unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
        inPlace: (words) => undelivered(line, words, heard, failed),
        went: sent.answers === undefined ? BUZZ.LIGHT : BUZZ.SUCCESS,
        done: () => {
          dropUndelivered(key);
          dropAnswersTo(itemId, sent.answers?.ask);
          hold(itemId, (was) => ({ ...was, taken: new Set(was.taken).add(key) }));
          donateThreadManager();
          onAccepted?.();
        },
      },
    );
  };

  const sendDraft = (sending: InboxDraft, fromBox: boolean, ticks = true) => {
    const unreadable = unreadableNumber(thread, sending);

    if (unreadable !== undefined) {
      hold(itemId, (was) => ({ ...was, note: unreadableWords(unreadable) }));
      buzz(BUZZ.ERROR);

      return false;
    }

    const message = inboxThreadSend(thread, sending, readers, ticks);

    if (message === undefined) {
      const missing = inboxMissing(thread, sending, readers, ticks);
      hold(itemId, (was) => ({
        ...was,
        note: missing === undefined ? undefined : missingWords(missing),
      }));
      buzz(BUZZ.ERROR);

      return false;
    }

    const asked = message.answers?.ask;

    if (!fromBox && asked !== undefined && answerOut(heldNow(itemId), asked)) return false;

    const sent = { ...message, revision: awaitsNod(inboxRowOf(item)) ? item.revision : undefined };
    const edited = fromBox ? heldNow(itemId).edited : undefined;
    const key = edited?.words === sentWords(sent) ? edited.key : randomUUID();

    const clears = fromBox || !emptyDraft(sending);

    if (clears) {
      hold(itemId, ({ edited: _sent, ...was }) => ({ ...was, draft: EMPTY_INBOX_DRAFT }));
    }

    sendReply(
      clears ? { ...sent, clearsDraft: sentAskPlace(draftPlace) } : sent,
      key,
      Date.now(),
      fromBox ? undefined : () => clearAskPicks(itemId, draftPlace, workspaceId, item.revision),
    );

    return true;
  };

  const send = (pressed?: InboxDraft) => sendDraft(pressed ?? heldNow(itemId).draft, true);
  const sendAnswer = (answer: InboxDraft) => sendDraft(answer, false);

  const sendPick = (answer: InboxDraft) => {
    const held = heldNow(itemId);

    return sendAnswer(answerWithBox(answer, held.draft, held.asNew === true));
  };

  const resolve = () => {
    const key = randomUUID();
    const draft = heldNow(itemId).draft;
    hold(itemId, (was) => ({
      ...was,
      note: undefined,
      sending: new Map(was.sending).set(key, {
        kind: INBOX_SENDING.CLOSE,
        revision: item.revision,
        at: Date.now(),
      }),
    }));
    const withdraw = settled([{ item, key }], SETTLE.RESOLVE);
    write(
      () => acts[ACT_KIND.AGENTS_INBOX_CLOSE]({ itemId, revision: item.revision, clientKey: key }),
      {
        refused: (answer) =>
          "failure" in answer
            ? refusedWords(answer.failure)
            : answer.taken
              ? undefined
              : NOT_RESOLVED[answer.item.status],
        unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
        inPlace: (words) => {
          withdraw();
          refuse(key, draft, words);
        },
        went: BUZZ.SUCCESS,
        done: () => clearAskPicks(itemId, draftPlace, workspaceId, item.revision),
      },
    );
  };

  const nod = (opened: boolean) => {
    if (heldNow(itemId).nodding !== undefined) return;
    const key = randomUUID();
    let taken = false;
    const ours = () => heldNow(itemId).nodding === key;
    hold(itemId, (was) => ({ ...was, note: undefined, nodding: key }));
    const withdraw = opened ? () => undefined : settled([{ item, key }], SETTLE.ACKNOWLEDGE);
    void write(
      () =>
        acts[ACT_KIND.AGENTS_INBOX_ANSWER]({
          itemId,
          revision: item.revision,
          reply: INBOX_REPLY.ACKNOWLEDGED,
          clientKey: key,
        }).then((answer) => {
          taken = !("failure" in answer) && answer.taken;

          return answer;
        }),
      {
        refused: (answer) =>
          "failure" in answer
            ? refusedWords(answer.failure)
            : answer.taken || answer.item.status !== INBOX_STATUS.OPEN
              ? undefined
              : NOT_ACKNOWLEDGED,
        unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
        inPlace: (words) => {
          if (ours()) hold(itemId, (was) => ({ ...was, note: words }));
        },
        went: opened ? undefined : BUZZ.SUCCESS,
      },
    ).then((went) => {
      if (ours()) hold(itemId, (was) => ({ ...was, nodding: undefined }));

      if (went && taken) clearAskPicks(itemId, draftPlace, workspaceId, item.revision);

      if (!went || !taken) withdraw();
    });
  };

  const acknowledge = () => nod(false);
  const settlesOnOpen = acknowledgedOnOpen(inboxRowOf(item), readerId);

  const opened = useRef<InboxOpened | undefined>(undefined);

  useEffect(() => {
    if (readerId === undefined || glance) return;
    const opening = nodOnOpen(opened.current, inboxRowOf(item), readerId, heldNow(itemId).draft);
    opened.current = opening.opened;

    if (opening.nods) nod(true);
  }, [itemId, item.revision, readerId, glance, settlesOnOpen]);

  const setAsNew = useCallback(
    (on: boolean) => hold(itemId, (was) => ({ ...was, asNew: on, note: undefined })),
    [itemId],
  );

  const startUnder = (text: string, attachments: readonly AgentAttachment[], key: string) => {
    if (starting.has(itemId)) return;
    starting.add(itemId);
    const at = undeliveredLine(key)?.at ?? Date.now();
    let startedId: string | undefined;
    let heard = true;

    const from =
      workspaceId !== undefined
        ? { itemId, workspaceId, taskId: holderTask(listed.holder)?.id ?? null }
        : undefined;

    hold(itemId, (was) => ({
      ...was,
      note: undefined,
      started: { key, words: text, attachments },
      startOut: key,
    }));
    void write(
      () =>
        acts[ACT_KIND.AGENTS_INBOX_START]({
          agentId: item.agentId,
          text,
          ...(attachments.length === 0 ? undefined : { attachments: [...attachments] }),
          clientKey: key,
          ...(from === undefined ? undefined : { from }),
        }).then(
          (answer) => {
            if (!("failure" in answer)) startedId = answer.item.id;
            else heard = answer.failure !== AGENT_CALL_FAILURE.UNANSWERED;

            return answer;
          },
          (cause: unknown) => {
            heard = heardRefusal(cause);
            throw cause;
          },
        ),
      {
        refused: (answer) => ("failure" in answer ? refusedWords(answer.failure) : undefined),
        unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
        inPlace: (words) => {
          hold(itemId, (was) => ({ ...was, note: heard ? words : was.note }));

          if (readerId === undefined) return;
          keepUndelivered(readerId, {
            key,
            taskId: holderTask(listed.holder)?.id ?? null,
            itemId,
            text,
            attachments,
            files: attachments.length,
            at,
            why: heard ? words : UNHEARD_UNDELIVERED,
            startsThread: true,
          });
        },
        went: BUZZ.SUCCESS,
        done: () => dropUndelivered(key),
      },
    ).then((went) => {
      starting.delete(itemId);
      hold(itemId, ({ startOut: _out, ...was }) => {
        if (!was.sending.has(key)) return was;
        const sending = new Map(was.sending);
        sending.delete(key);

        return { ...was, sending };
      });

      if (!went || startedId === undefined || heldNow(itemId).started?.key !== key) return;
      donateThreadManager();
      hold(itemId, ({ started: _sent, ...was }) => was);
      onStarted?.(startedId);
    });
  };

  const start = (sending: InboxDraft): boolean => {
    const text = sending.note.trim();

    if (text === "" || starting.has(itemId)) return false;
    const { attachments } = sending;
    const before = heldNow(itemId).started;

    const key =
      before?.words === text && samePictures(before.attachments, attachments)
        ? before.key
        : randomUUID();

    let clearedDraft: InboxDraft | undefined;
    hold(itemId, (was) => {
      clearedDraft = { ...was.draft, note: "", attachments: [] };

      return {
        ...was,
        draft: clearedDraft,
        asNew: false,
      };
    });

    if (clearedDraft !== undefined) {
      syncAskDraftChange(draftPlace, clearedDraft, workspaceId, item.revision);
    }

    startUnder(text, attachments, key);

    return true;
  };

  const nodsOn = (held: InboxDraft) =>
    !asNew &&
    nodding === undefined &&
    awaitsNod(inboxRowOf(item)) &&
    (glance || !settlesOnOpen) &&
    emptyDraft(held);

  const sendTyped = (typed: string): boolean => {
    const now = heldNow(itemId);
    const sending = { ...now.draft, note: typed };

    if (now.asNew === true) return start(sending);

    if (nodsOn(sending)) {
      acknowledge();

      return true;
    }

    const ready =
      unreadableNumber(thread, sending) !== undefined ||
      inboxThreadSend(thread, sending, readers, true) !== undefined;

    if (typed.trim() === "" && !ready) return false;

    return send(sending);
  };

  const retryUndelivered = (key: string) => {
    const line = undeliveredLine(key);

    if (line === undefined || filesLost(line)) return;

    if (line.startsThread === true) {
      startUnder(line.text, line.attachments, key);

      return;
    }

    if (heldNow(itemId).sending.has(key)) return;
    sendReply(line, key, line.at);
  };

  const editUndelivered = (key: string) => {
    const line = undeliveredLine(key);

    if (line === undefined) return;
    const prevRevision = revisionAt(draftPlace);
    const went = undeliveredDraft(thread, line);
    let prevDraft: InboxDraft | undefined;
    let restoredDraft: InboxDraft | undefined;
    hold(itemId, (was) => {
      prevDraft = was.draft;
      restoredDraft = undeliveredTakenBack(was.draft, went);

      return {
        ...was,
        draft: restoredDraft,
        note: undefined,
        ...(line.startsThread === true
          ? { asNew: true, started: { key, words: line.text, attachments: line.attachments } }
          : { edited: { key, words: sentWords(line) } }),
      };
    });

    if (restoredDraft !== undefined && prevDraft !== undefined) {
      const nextRevision = !inboxDraftHasPicks(restoredDraft)
        ? undefined
        : sameInboxPicks(prevDraft, restoredDraft)
          ? prevRevision
          : item.revision;

      syncAskDraftChange(draftPlace, restoredDraft, workspaceId, nextRevision);
    }

    dropUndelivered(key);
    void acts[ACT_KIND.AGENTS_INBOX_UNSEND]({ itemId, clientKey: key }).catch(() => undefined);
  };

  const deleteUndelivered = (key: string) => {
    dropUndelivered(key);
    void acts[ACT_KIND.AGENTS_INBOX_UNSEND]({ itemId, clientKey: key }).catch(() => undefined);
  };

  useEffect(() => {
    if (notified === undefined || glance) return;
    const sending = pressedDraft(thread, notified);

    if (sending === undefined && reading) return;
    hold(itemId, ({ pressed: _taken, ...was }) => was);

    if (sending !== undefined) sendDraft(sending, true, false);
  }, [notified, glance, reading, item.thread]);

  return {
    itemId,
    shownWith: (held) => ({
      answerReady:
        unreadableNumber(thread, held) !== undefined ||
        inboxThreadSend(thread, held, readers, true) !== undefined,
      nods: nodsOn(held),
    }),
    onDraft,
    note,
    send,
    sendAnswer,
    answering: (askId) => answerOut({ sending: sendingNow }, askId),
    sendPick,
    resolve,
    acknowledge,
    asNew,
    setAsNew,
    sendTyped,
    retryUndelivered,
    editUndelivered,
    deleteUndelivered,
  };
}

export function useStartsAsNew(itemId: string | undefined): boolean {
  return useHeldValue(
    itemId === undefined ? NO_THREAD : heldOf(itemId),
    (held) => held.asNew === true,
  );
}

export function useThreadDraft(answer: ThreadAnswer): ThreadDraftShown {
  const draft = useHeldValue(heldOf(answer.itemId), (held) => held.draft);

  return { draft, ...answer.shownWith(draft) };
}
