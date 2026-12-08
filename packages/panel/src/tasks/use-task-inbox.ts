import { messageFailureWords } from "@repo/features/agent-refusal-words";
import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  type AgentInboxAnsweredView,
  type AgentInboxAnswerParams,
  type AgentInboxAttachmentParams,
  type AgentInboxAttachmentView,
  type AgentInboxMessagedView,
  type AgentInboxMessageParams,
  type AgentInboxStartParams,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { type InboxFields, inboxAskingThread, inboxRowOf } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft, inboxThreadSend } from "@repo/features/inbox-draft";
import { awaitsNod, readersItem } from "@repo/features/inbox-list-model";
import {
  BEHIND_UNDELIVERED,
  filesLost,
  UNHEARD_UNDELIVERED,
  type UndeliveredFailure,
  type UndeliveredReply,
  undeliveredDraft,
  undeliveredOn,
} from "@repo/features/inbox-undelivered";
import {
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  inboxThreadOrder,
} from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppInboxStartOut } from "@repo/host/app-state";
import { HELD_STANDING, heldValue, standingHolds } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import {
  changesOn,
  emptyOverlay,
  layOverlay,
  type Overlay,
  type OverlayKind,
  overlaid,
  settleOverlay,
  takeOverlay,
} from "@repo/sync/overlay";
import { useMinute } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSelector } from "@tanstack/react-store";
import { Equal } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import {
  DRAFT_PLACE,
  type Draft,
  type DraftPlace,
  draftOfItem,
  EMPTY_DRAFT,
  holdsPicks,
  type InboxPlace,
  picksStandOn,
  useDraftWriter,
  useInboxDraftStandings,
  useInboxDraftsBeside,
  withoutPicks,
} from "../composer-drafts.js";
import {
  holderInboxQuery,
  holderInboxRetryMutation,
  inboxItemsRetryMutation,
  useHeld,
} from "../live-reads.js";
import type { PictureReader } from "../picture-query.js";
import { usePoolRows } from "../pool-rows.js";
import { useSendQueue } from "../send-queue.js";
import { selectInboxStarts, useAppStateSlice } from "../use-app-state.js";

import type { InboxAcknowledger } from "./inbox-acknowledge.js";
import { useInboxArrivals } from "./inbox-arrivals.js";
import { type InboxBoardView, type InboxNote, inboxBoard } from "./inbox-model.js";
import { undeliveredReplies } from "./inbox-undelivered.js";
import { pendingOf } from "./item-thread-rows.js";
import { type HeldUpdate, heldUpdateOver, joinedAhead } from "./refused-send.js";
import { sentAttachments, useMessagesFromDevice } from "./thread-rows.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

const NOT_SENDING: ReadonlySet<string> = new Set();

export type InboxAnswerer = (params: AgentInboxAnswerParams) => Promise<AgentInboxAnsweredView>;

export type InboxMessenger = (params: AgentInboxMessageParams) => Promise<AgentInboxMessagedView>;

export type InboxThreadStarter = (params: AgentInboxStartParams) => Promise<AgentInboxMessagedView>;

export type InboxImageReader = (
  params: AgentInboxAttachmentParams,
) => Promise<AgentInboxAttachmentView>;

export interface PendingInboxReply {
  readonly key: string;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly answers?: InboxAnswers | undefined;
  readonly at: number;
}

const NO_REPLIES: readonly PendingInboxReply[] = [];

const NO_STARTS: ReadonlyMap<string, readonly PendingInboxReply[]> = new Map();

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

const NO_UNSENT: readonly PooledMessage[] = [];

function keyOf(row: PooledMessage): string {
  return row.clientKey ?? row.id;
}

function askedOn(row: PooledMessage): string {
  return row.startedFrom?.itemId ?? row.itemId ?? row.id;
}

function outboxPending(
  rows: readonly PooledMessage[],
): ReadonlyMap<string, readonly PendingInboxReply[]> {
  const byItem = new Map<string, PendingInboxReply[]>();

  for (const row of rows) {
    if (row.refused !== undefined) continue;
    const itemId = askedOn(row);
    byItem.set(itemId, [...(byItem.get(itemId) ?? []), pendingOf(row)]);
  }

  return byItem;
}

function outboxUndelivered(
  rows: readonly PooledMessage[],
  taskId: string | null,
): readonly UndeliveredReply[] {
  return rows.flatMap((row) => {
    const { refused } = row;

    if (refused === undefined) return [];
    const unheard = refused.failure === AGENT_CALL_FAILURE.UNANSWERED;

    return [
      {
        key: keyOf(row),
        taskId,
        itemId: askedOn(row),
        text: row.text,
        attachments: sentAttachments(row) ?? [],
        files: row.attachments.length,
        ...(row.answers === null ? undefined : { answers: row.answers }),
        at: row.createdAt,
        why: unheard ? UNHEARD_UNDELIVERED : messageFailureWords(refused.failure),
        failed: refused,
        ...(row.startedFrom === undefined ? undefined : { startsThread: true as const }),
      },
    ];
  });
}

function outboxItemOf(rows: readonly PooledMessage[], key: string): string | undefined {
  return rows.find((row) => keyOf(row) === key)?.itemId ?? undefined;
}

const refusedStartsKept = new Set<string>();

export function useRefusedStartsKept(): void {
  const refused = useAppStateSlice(selectInboxStarts)?.refused;

  useEffect(() => {
    const fresh = (refused ?? []).filter((start) => !refusedStartsKept.has(start.key));

    if (fresh.length === 0) return;

    for (const start of fresh) refusedStartsKept.add(start.key);
    undeliveredReplies.set((now) => [
      ...now.filter((line) => !fresh.some((start) => start.key === line.key)),
      ...fresh.map(({ key, itemId, taskId, text, attachments, at, failure }) => ({
        key,
        taskId,
        itemId,
        text,
        attachments,
        files: attachments.length,
        at,
        why: messageFailureWords(failure),
        failed: { failure },
        startsThread: true as const,
      })),
    ]);
  }, [refused]);
}

function startsByItem(
  starts: readonly AppInboxStartOut[] | undefined,
): ReadonlyMap<string, readonly PendingInboxReply[]> {
  if (starts === undefined || starts.length === 0) return NO_STARTS;
  const byItem = new Map<string, PendingInboxReply[]>();

  for (const { itemId, key, text, attachments, at } of starts) {
    byItem.set(itemId, [...(byItem.get(itemId) ?? []), { key, text, attachments, at }]);
  }

  return byItem;
}

function holdsSent(item: InboxItem, key: string): boolean {
  return (item.thread ?? inboxRowOf(item).digest.tail).some((message) => message.clientKey === key);
}

const OVERLAY_OWNER = {
  INBOX_REPLY: "panel.inboxReply",
} as const;

interface ReplyLaid {
  readonly reply: PendingInboxReply;
  readonly message?: InboxMessage | undefined;
}

const REPLY_OVERLAY: OverlayKind<InboxItem, ReplyLaid> = {
  key: (laid) => laid.reply.key,
  settledBy: (item, laid) =>
    item === undefined ? laid.message !== undefined : holdsSent(item, laid.reply.key),
  lay: (item, laid) => {
    if (item.thread === undefined) return item;

    const lacking = laid.flatMap(({ reply, message }) =>
      message === undefined || holdsSent(item, reply.key) ? [] : [message],
    );

    if (lacking.length === 0) return item;

    return { ...item, thread: [...item.thread, ...lacking].toSorted(inboxThreadOrder) };
  },
};

function repliesOf(overlay: Overlay<ReplyLaid>): ReadonlyMap<string, readonly PendingInboxReply[]> {
  return new Map(
    [...overlay.keys()].map((itemId) => [
      itemId,
      changesOn(overlay, itemId).flatMap((laid) =>
        laid.message === undefined ? [laid.reply] : [],
      ),
    ]),
  );
}

function syncedRows(pushed: readonly InboxItem[] | undefined): ReadonlyMap<string, InboxItem> {
  return new Map((pushed ?? []).map((item) => [item.id, item]));
}

function goneFrom(
  was: ReadonlyMap<string, InboxItem>,
  now: ReadonlyMap<string, InboxItem>,
): ReadonlySet<string> {
  return new Set([...was.keys()].filter((id) => !now.has(id)));
}

export function pendingRepliesOn(
  pending: TaskInboxControl["pendingReplies"],
  item: InboxItem,
): readonly PendingInboxReply[] {
  const replies = pending.get(item.id);

  if (replies === undefined) return NO_REPLIES;

  return replies.filter((reply) => !holdsSent(item, reply.key));
}

export function undeliveredRepliesOn(
  control: Pick<TaskInboxControl, "undelivered" | "pendingReplies">,
  item: InboxItem,
): readonly UndeliveredReply[] {
  const pending = control.pendingReplies.get(item.id) ?? NO_REPLIES;

  const out = (key: string) =>
    pending.some((reply) => reply.key === key) ||
    (item.thread ?? []).some((message) => message.id === key);

  return undeliveredOn(control.undelivered, item.id, (key) => holdsSent(item, key) || out(key));
}

export interface TaskInboxControl {
  readonly board: InboxBoardView;
  readonly reading: boolean;
  readonly read: boolean;
  readonly drawn: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly sending: ReadonlySet<string>;
  readonly pendingReplies: ReadonlyMap<string, readonly PendingInboxReply[]>;
  readonly sentOn: (item: InboxItem) => InboxItem;
  readonly queuedOn: ReadonlySet<string>;
  readonly undelivered: readonly UndeliveredReply[];
  readonly onRetryUndelivered: (item: InboxItem, reply: UndeliveredReply) => void;
  readonly onEditUndelivered: (item: InboxItem, reply: UndeliveredReply) => void;
  readonly onUndeliveredStart: (
    item: InboxItem,
    start: UndeliveredStart,
    undelivered: Undelivered,
  ) => void;
  readonly onDropUndelivered: (key: string) => void;
  readonly notes: ReadonlyMap<string, InboxNote>;
  readonly onDropNote: (itemId: string, note: InboxNote) => void;
  readonly draftOf: (item: InboxFields) => InboxDraft;
  readonly placeOf: (item: InboxFields) => DraftPlace;
  readonly drafted: boolean;
  readonly onDraft: (item: InboxFields, draft: InboxDraft) => void;
  readonly onPicks: (item: InboxFields, picks: InboxPicks) => void;
  readonly onHeld: (item: InboxFields, next: Parameters<HeldUpdate>[0]) => void;
  readonly onAcknowledge: (item: InboxFields, held?: InboxAcknowledger) => void;
  readonly onMessage: (item: InboxItem, draft: InboxDraft, taken?: () => void) => void;
  readonly images: InboxImageReads;
}

const INBOX_NOT_TAKEN_NOTE = {
  CHANGED: "The agent changed this item before your answer landed. Answer it as it stands now.",
  ANSWERED: "This item was already answered.",
  CLOSED: "The agent took this item back.",
  CLOSED_BY_MEMBER: "This item was already resolved.",
} as const;

function notTakenNote(item: InboxItem): string {
  switch (item.status) {
    case INBOX_STATUS.ANSWERED:
      return INBOX_NOT_TAKEN_NOTE.ANSWERED;
    case INBOX_STATUS.CLOSED:
      return item.closedBy === undefined
        ? INBOX_NOT_TAKEN_NOTE.CLOSED
        : INBOX_NOT_TAKEN_NOTE.CLOSED_BY_MEMBER;
    case INBOX_STATUS.OPEN:
      return INBOX_NOT_TAKEN_NOTE.CHANGED;
  }
}

interface Restored {
  readonly itemId: string;
  readonly said: InboxNote;
  readonly place: InboxPlace;
  readonly draft: Draft;
}

interface Attempt {
  readonly key: string;
  readonly words: string;
}

function keyFor(attempts: Map<string, Attempt>, itemId: string, words: string): string {
  const was = attempts.get(itemId);
  attempts.delete(itemId);

  return was?.words === words ? was.key : crypto.randomUUID();
}

interface QueuedReply {
  readonly params: AgentInboxMessageParams;
  readonly at: number;
  readonly shown: PendingInboxReply;
}

interface UndeliveredStart {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly clientKey: string;
}

interface ReplySent {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
}

function sentWords({ text, attachments, answers, revision }: ReplySent): string {
  return JSON.stringify([text, attachments, answers, revision]);
}

function queuedReply(itemId: string, sent: ReplySent, key: string): QueuedReply {
  const { text, attachments, answers, revision } = sent;
  const at = Date.now();

  return {
    params: {
      itemId,
      text,
      ...(attachments.length === 0 ? undefined : { attachments }),
      ...(answers === undefined ? undefined : { answers }),
      ...(revision === undefined ? undefined : { revision }),
      clientKey: key,
    },
    at,
    shown: { key, text, attachments, ...(answers === undefined ? undefined : { answers }), at },
  };
}

interface Undelivered {
  readonly why: string;
  readonly failed: UndeliveredFailure;
}

function undeliveredOf(
  reply: QueuedReply,
  taskId: string | null,
  { why, failed }: Undelivered,
): UndeliveredReply {
  const { itemId, clientKey: key, text, attachments, answers, revision } = reply.params;

  return {
    key,
    taskId,
    itemId,
    text,
    attachments: attachments ?? [],
    files: attachments?.length ?? 0,
    ...(answers === undefined ? undefined : { answers }),
    ...(revision === undefined ? undefined : { revision }),
    at: reply.at,
    why,
    failed,
  };
}

interface Held {
  readonly taskId: string | undefined;
  readonly agentId: string | undefined;
  readonly items: readonly InboxItem[];
  readonly drawn: boolean;
}

function fresh(
  taskId: string | undefined,
  agentId: string | undefined,
  read: readonly InboxItem[] | undefined,
): Held {
  return { taskId, agentId, items: read ?? [], drawn: read !== undefined };
}

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const NO_FED: readonly InboxItem[] = [];

function fedItemsOf(
  fed: AppInboxItems | undefined,
  taskId: string | undefined,
  agentId: string | undefined,
): readonly InboxItem[] | undefined {
  if (fed === undefined) return undefined;

  if (taskId !== undefined) return fed[INBOX_SCOPE_KIND.TASK][taskId];

  return agentId === undefined ? undefined : (fed.agents?.[agentId] ?? NO_FED);
}

export interface InboxImageReads {
  readonly read: PictureReader;
}

function draftPlace(item: InboxFields, taskId: string | null): InboxPlace {
  return { kind: DRAFT_PLACE.INBOX, taskId: taskId, agentId: item.agentId, itemId: item.id };
}

function withItem(items: readonly InboxItem[], item: InboxItem): readonly InboxItem[] {
  return items.some((each) => each.id === item.id)
    ? items.map((each) => (each.id === item.id ? item : each))
    : [item, ...items];
}

function caughtUp(item: InboxItem, draft: Pick<Draft, "revision">): boolean {
  return draft.revision === undefined || item.revision >= draft.revision;
}

function keptDraft(draft: InboxDraft, revision: number): Draft {
  return {
    revision,
    text: draft.note,
    attachments: draft.attachments,
    choices: draft.choices,
    values: draft.values,
    steps: draft.steps,
    press: draft.press,
  };
}

function withTakenBack(now: Draft, went: Draft): Draft {
  if (holdsNothing(now)) return went;

  return { ...(holdsPicks(now) ? now : went), ...joinedAhead(went, now) };
}

function draftOfUndelivered(item: InboxItem, reply: UndeliveredReply): Draft {
  return keptDraft(undeliveredDraft(item.thread ?? [], reply), item.revision);
}

function sameFiles(now: Draft["attachments"], back: Draft["attachments"]): boolean {
  return (
    now === back ||
    (now.length === back.length &&
      now.every(
        (file, at) =>
          file.name === back[at]?.name &&
          file.mediaType === back[at]?.mediaType &&
          file.data.length === back[at]?.data.length,
      ))
  );
}

function holdsOnly(now: Draft, back: Draft): boolean {
  return (
    now.text === back.text &&
    now.press === back.press &&
    sameFiles(now.attachments, back.attachments) &&
    JSON.stringify([now.choices, now.values, now.steps ?? []]) ===
      JSON.stringify([back.choices, back.values, back.steps ?? []])
  );
}

function holdsNothing(draft: Draft): boolean {
  return (
    draft.text === "" &&
    draft.attachments.length === 0 &&
    draft.choices.length === 0 &&
    draft.values.length === 0 &&
    (draft.steps ?? []).length === 0 &&
    draft.press === undefined
  );
}

type InboxCardDrafts = Pick<
  TaskInboxControl,
  "draftOf" | "placeOf" | "drafted" | "onDraft" | "onPicks" | "onHeld"
>;

type InboxPicks = Pick<InboxDraft, "choices" | "values" | "steps" | "press">;

export type HeldTaskInboxControl = Omit<TaskInboxControl, keyof InboxCardDrafts> & {
  readonly whole: readonly InboxItem[] | undefined;
};

export function useTaskInbox(input: Parameters<typeof useHeldTaskInbox>[0]): TaskInboxControl {
  const held = useHeldTaskInbox(input);
  useInboxDraftsLetGo(held, input);

  return { ...held, ...useInboxCardDrafts(held, input) };
}

export function useHeldTaskInbox(input: {
  taskId: string | undefined;
  agentId?: string | undefined;
  shown: boolean;
  onScreen?: boolean | undefined;
  waiting: boolean;
  readerId: string | undefined;
  agents: {
    readonly heldIds: readonly string[] | undefined;
    readonly answerInbox: InboxAnswerer;
    readonly messageInbox: InboxMessenger;
    readonly readInboxImage: InboxImageReader;
    readonly onRetryList: () => void;
  };
}): HeldTaskInboxControl {
  const { taskId, shown, waiting, readerId, agents } = input;
  const agentId = taskId === undefined ? input.agentId : undefined;

  const readable = (agents.heldIds?.length ?? 0) > 0 || waiting;
  const active = shown && taskId !== undefined && readable;
  const holderKey = active ? { kind: INBOX_SCOPE_KIND.TASK, id: taskId } : undefined;
  const holder = useQuery(holderInboxQuery(holderKey));
  const holderKept = useHeld(holderInboxQuery(holderKey)).standing === HELD_STANDING.KEPT;
  const { mutate: retryHolder } = useMutation(holderInboxRetryMutation());
  const holderId = holderKey?.id;

  const { mutate: retryFeed } = useMutation(inboxItemsRetryMutation());
  const feedHolds = agentId !== undefined;

  const onRetry = useCallback(() => {
    if (holderId !== undefined) retryHolder({ kind: INBOX_SCOPE_KIND.TASK, id: holderId });
    else if (feedHolds) retryFeed();
  }, [retryHolder, holderId, feedHolds, retryFeed]);

  const feed = useInboxItems(INBOX_ITEMS_REACH.WHOLE);
  const fed = fedItemsOf(heldValue(feed), taskId, agentId);
  const pushed = holder.data ?? fed;
  const byFeed = agentId !== undefined && shown;
  const read = holder.isSuccess || (byFeed && standingHolds(feed.standing));
  const failed = holder.isError || (byFeed && feed.standing === HELD_STANDING.NEVER_FAILED);
  const [held, setHeld] = useState<Held>(() => fresh(taskId, agentId, pushed));

  if (held.taskId !== taskId || held.agentId !== agentId) setHeld(fresh(taskId, agentId, pushed));
  useInboxArrivals(
    { taskId: held.taskId, items: held.items, read: held.drawn },
    input.onScreen === true,
  );
  const readInboxImage = input.agents.readInboxImage;

  const images = useMemo<InboxImageReads>(
    () => ({
      read: (itemId, attachmentId) => readInboxImage({ itemId, attachmentId }),
    }),
    [readInboxImage],
  );

  const [sending, setSending] = useState<ReadonlySet<string>>(NOT_SENDING);

  const [replies, setReplies] = useState(emptyOverlay<ReplyLaid>);
  const pendingReplies = useMemo(() => repliesOf(replies), [replies]);

  const sentOn = useCallback(
    (item: InboxItem) => overlaid(REPLY_OVERLAY, replies, [item], (each) => each.id)[0] ?? item,
    [replies],
  );

  const items = useMemo(
    () => overlaid(REPLY_OVERLAY, replies, held.items, (item) => item.id),
    [replies, held.items],
  );

  const inboxStarts = useAppStateSlice(selectInboxStarts);
  const startsOut = useMemo(() => startsByItem(inboxStarts?.starts), [inboxStarts]);
  const fromDevice = useMessagesFromDevice();

  const outbox = usePoolRows(
    POOL_KIND.MESSAGE,
    POOL_INDEX.OUTBOX,
    fromDevice ? readerId : undefined,
  );

  const unsent = fromDevice && outbox.status === WINDOW_READ.ROWS ? outbox.rows : NO_UNSENT;
  const unsentNow = useRef(unsent);
  unsentNow.current = unsent;

  const pendingShown = useMemo(() => {
    const kept = new Set(unsent.map(keyOf));
    const ahead = fromDevice ? outboxPending(unsent) : pendingReplies;

    if (startsOut.size === 0) return ahead;
    const shown = new Map(ahead);

    for (const [itemId, starts] of startsOut) {
      const left = starts.filter((start) => !kept.has(start.key));
      shown.set(itemId, [...(shown.get(itemId) ?? NO_REPLIES), ...left]);
    }

    return shown;
  }, [fromDevice, unsent, pendingReplies, startsOut]);

  const [queuedOn, setQueuedOn] = useState<ReadonlySet<string>>(NOT_SENDING);

  const [notes, setNotes] = useState<ReadonlyMap<string, InboxNote>>(new Map());
  const undeliveredAll = useSelector(undeliveredReplies.store);
  const draftsOn = taskId ?? null;
  const writer = useDraftWriter();
  const attempts = useRef(new Map<string, Attempt>());
  const out = useRef(new Set<string>());
  const queue = useSendQueue();
  const queued = useRef(new Map<string, readonly QueuedReply[]>());
  const { mutate: unsendInbox } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_UNSEND));
  const answered = useRef(new Map<string, InboxItem>());
  const restored = useRef(new Map<string, Restored>());
  const synced = useRef(syncedRows(pushed));
  const latest = useRef({ ...agents, taskId });
  latest.current = { ...agents, taskId };

  useEffect(() => {
    const rows = syncedRows(pushed);
    const gone = goneFrom(synced.current, rows);
    synced.current = rows;
    setReplies(settleOverlay(REPLY_OVERLAY, rows, gone));

    if (pushed === undefined) {
      setHeld((was) => (was.drawn ? fresh(was.taskId, was.agentId, undefined) : was));

      return;
    }

    setHeld((was) =>
      was.drawn && was.items === pushed ? was : { ...was, items: pushed, drawn: true },
    );
  }, [pushed]);

  const note = useCallback((itemId: string, said: InboxNote | undefined) => {
    setNotes((was) => {
      if (said === undefined && !was.has(itemId)) return was;
      const next = new Map(was);

      if (said === undefined) next.delete(itemId);
      else next.set(itemId, said);

      return next;
    });
  }, []);

  const onDropNote = useCallback((itemId: string, said: InboxNote) => {
    setNotes((was) => {
      if (was.get(itemId) !== said) return was;
      const next = new Map(was);
      next.delete(itemId);

      return next;
    });
  }, []);

  useEffect(() => {
    for (const row of unsent) {
      const back = restored.current.get(keyOf(row));

      if (back === undefined) continue;
      restored.current.delete(keyOf(row));
      onDropNote(back.itemId, back.said);
      writer.update(back.place, (now) => (holdsOnly(now, back.draft) ? EMPTY_DRAFT : now));
    }
  }, [unsent, writer, onDropNote]);

  const refused = useCallback(
    (itemId: string, failure: AgentCallFailure): InboxNote => {
      const said = { words: messageFailureWords(failure), failure };
      note(itemId, said);

      if (failure === AGENT_CALL_FAILURE.NOT_FOUND) latest.current.onRetryList();

      return said;
    },
    [note],
  );

  const requeue = useCallback(
    (itemId: string, change: (was: readonly QueuedReply[]) => readonly QueuedReply[]) => {
      const next = change(queued.current.get(itemId) ?? []);

      if (next.length === 0) queued.current.delete(itemId);
      else queued.current.set(itemId, next);

      setQueuedOn((standing) =>
        standing.has(itemId) === next.length > 0 ? standing : new Set(queued.current.keys()),
      );
    },
    [],
  );

  const undelivered = useMemo(() => {
    const kept = new Set(unsent.map(keyOf));

    const legacy = undeliveredAll.filter(
      (reply) => reply.taskId === draftsOn && !kept.has(reply.key),
    );

    return fromDevice ? [...outboxUndelivered(unsent, draftsOn), ...legacy] : legacy;
  }, [fromDevice, unsent, undeliveredAll, draftsOn]);

  const whole = holderKept ? undefined : holder.data;
  useEffect(() => {
    if (!held.drawn || (held.taskId ?? null) !== draftsOn) return;

    const settled = undelivered.filter((reply) => {
      const item = items.find((each) => each.id === reply.itemId);

      if (item === undefined)
        return whole !== undefined && !whole.some((each) => each.id === reply.itemId);

      return reply.startsThread === true
        ? items.some((each) => holdsSent(each, reply.key))
        : holdsSent(item, reply.key);
    });

    if (settled.length === 0) return;
    const keys = new Set(settled.map((reply) => reply.key));
    undeliveredReplies.set((now) => now.filter((reply) => !keys.has(reply.key)));
  }, [held, items, whole, undelivered, draftsOn]);

  const onAcknowledge = useCallback(
    (item: InboxFields, held?: InboxAcknowledger) => {
      if (out.current.has(item.id)) return;
      out.current.add(item.id);
      const words = JSON.stringify([item.revision, INBOX_REPLY.ACKNOWLEDGED]);
      const key = keyFor(attempts.current, item.id, words);
      setSending((standing) => new Set(standing).add(item.id));
      note(item.id, undefined);

      const release = () => {
        out.current.delete(item.id);
        setSending((standing) => {
          if (!standing.has(item.id)) return standing;

          if (standing.size === 1) return NOT_SENDING;
          const next = new Set(standing);
          next.delete(item.id);

          return next;
        });
      };

      queue.after(item.id, async () => {
        const settled = answered.current.get(item.id);

        if (
          settled !== undefined &&
          settled.revision === item.revision &&
          !awaitsNod(inboxRowOf(settled))
        ) {
          release();

          return;
        }

        if (held !== undefined) {
          held([item]);
          release();

          return;
        }

        const answer = await latest.current
          .answerInbox({
            itemId: item.id,
            revision: item.revision,
            reply: INBOX_REPLY.ACKNOWLEDGED,
            clientKey: key,
          })
          .catch((): AgentInboxAnsweredView => UNANSWERED);

        release();

        if ("failure" in answer) {
          attempts.current.set(item.id, { key, words });
          refused(item.id, answer.failure);

          return;
        }

        if (!answer.taken) {
          note(item.id, { words: notTakenNote(answer.item) });

          return;
        }

        if (item.needsReply) latest.current.onRetryList();
      });
    },
    [note, refused, queue],
  );

  const sendThrough = useCallback(
    (item: InboxItem, reply: QueuedReply, taken?: () => void) => {
      const ours = (each: QueuedReply) => each.params.clientKey === reply.params.clientKey;
      const askedOn = taskId;
      const keptOn = draftsOn;
      requeue(item.id, (was) => [...was, reply]);

      void latest.current
        .messageInbox(reply.params)
        .catch((): AgentInboxMessagedView => UNANSWERED)
        .then((answer) => {
          requeue(item.id, (was) => was.filter((each) => !ours(each)));

          if ("failure" in answer) {
            const kept = unsentNow.current.some((row) => keyOf(row) === reply.params.clientKey);

            if (kept) {
              if (answer.failure !== AGENT_CALL_FAILURE.UNANSWERED)
                refused(item.id, answer.failure);

              return;
            }

            const went = undeliveredOf(reply, keptOn, {
              why: UNHEARD_UNDELIVERED,
              failed: answer,
            });

            const back = draftOfUndelivered(item, went);
            const place = draftPlace(item, keptOn);

            attempts.current.set(item.id, {
              key: reply.params.clientKey,
              words: sentWords(went),
            });
            writer.update(place, (now) => withTakenBack(now, back));

            const said = refused(item.id, answer.failure);
            restored.current.set(reply.params.clientKey, {
              itemId: item.id,
              said,
              place,
              draft: back,
            });

            return;
          }

          answered.current.set(item.id, answer.item);
          setHeld((standing) =>
            standing.taskId === askedOn
              ? { ...standing, items: withItem(standing.items, answer.item) }
              : standing,
          );
          latest.current.onRetryList();
          taken?.();
        });
    },
    [refused, taskId, draftsOn, writer, requeue],
  );

  const sendHeld = useCallback(
    (item: InboxItem, reply: QueuedReply, taken?: () => void) => {
      requeue(item.id, (was) => [...was, reply]);
      setReplies(
        layOverlay(OVERLAY_OWNER.INBOX_REPLY, REPLY_OVERLAY, item.id, { reply: reply.shown }),
      );
      const askedOn = taskId;
      const keptOn = draftsOn;
      const ours = (each: QueuedReply) => each.params.clientKey === reply.params.clientKey;
      queue.after(item.id, async () => {
        if (!(queued.current.get(item.id) ?? []).some(ours)) return;

        const answer = await latest.current
          .messageInbox(reply.params)
          .catch((): AgentInboxMessagedView => UNANSWERED);

        if ("failure" in answer) {
          const standing = queued.current.get(item.id) ?? [];
          const behind = standing.slice(standing.findIndex(ours) + 1);
          requeue(item.id, (was) => was.filter((each) => !ours(each) && !behind.includes(each)));
          const keys = [reply, ...behind].map((each) => each.params.clientKey);
          setReplies(takeOverlay(REPLY_OVERLAY, item.id, new Set(keys)));
          const unheard = answer.failure === AGENT_CALL_FAILURE.UNANSWERED;
          const why = unheard ? UNHEARD_UNDELIVERED : messageFailureWords(answer.failure);

          const lines = [
            undeliveredOf(reply, keptOn, { why, failed: answer }),
            ...behind.map((each) =>
              undeliveredOf(each, keptOn, { why: BEHIND_UNDELIVERED, failed: answer }),
            ),
          ];

          undeliveredReplies.set((now) => [
            ...now.filter((line) => !lines.some((each) => each.key === line.key)),
            ...lines,
          ]);

          if (!unheard) refused(item.id, answer.failure);

          return;
        }

        requeue(item.id, (was) => was.filter((each) => !ours(each)));
        undeliveredReplies.set((now) => now.filter((line) => line.key !== reply.params.clientKey));
        answered.current.set(item.id, answer.item);
        const key = reply.params.clientKey;
        const message = answer.item.thread?.find((each) => each.clientKey === key);
        setReplies(
          message === undefined
            ? takeOverlay(REPLY_OVERLAY, item.id, new Set([key]))
            : layOverlay<InboxItem, ReplyLaid>(OVERLAY_OWNER.INBOX_REPLY, REPLY_OVERLAY, item.id, {
                reply: reply.shown,
                message,
              }),
        );

        setHeld((standing) =>
          standing.taskId === askedOn
            ? { ...standing, items: withItem(standing.items, answer.item) }
            : standing,
        );
        latest.current.onRetryList();
        taken?.();
      });
    },
    [refused, taskId, draftsOn, queue, requeue],
  );

  const sendReply = fromDevice ? sendThrough : sendHeld;

  const onMessage = useCallback(
    (item: InboxItem, draft: InboxDraft, taken?: () => void) => {
      const message = inboxThreadSend(inboxAskingThread(item), draft, readersItem(item, readerId));

      if (message === undefined || out.current.has(item.id)) return;

      const sent = {
        ...message,
        revision: awaitsNod(inboxRowOf(item)) ? item.revision : undefined,
      };

      const key = keyFor(attempts.current, item.id, sentWords(sent));
      note(item.id, undefined);
      writer.update(draftPlace(item, draftsOn), () => EMPTY_DRAFT);
      sendReply(item, queuedReply(item.id, sent, key), taken);
    },
    [note, writer, draftsOn, sendReply, readerId],
  );

  const letGo = useCallback(
    (key: string) => {
      undeliveredReplies.set((now) => now.filter((each) => each.key !== key));

      if (!fromDevice) return;
      const itemId = outboxItemOf(unsentNow.current, key);

      if (itemId !== undefined) unsendInbox({ itemId, clientKey: key });
    },
    [fromDevice, unsendInbox],
  );

  const onRetryUndelivered = useCallback(
    (item: InboxItem, reply: UndeliveredReply) => {
      if (filesLost(reply) || out.current.has(item.id)) return;

      if (fromDevice && reply.startsThread === true) return;
      note(item.id, undefined);

      if (!fromDevice) {
        sendReply(item, queuedReply(item.id, reply, reply.key));

        return;
      }

      undeliveredReplies.set((now) => now.filter((each) => each.key !== reply.key));
      const revision = reply.revision ?? (awaitsNod(inboxRowOf(item)) ? item.revision : undefined);
      sendReply(item, queuedReply(item.id, { ...reply, revision }, reply.key));
    },
    [note, sendReply, fromDevice],
  );

  const onEditUndelivered = useCallback(
    (item: InboxItem, reply: UndeliveredReply) => {
      const { key } = reply;
      letGo(key);
      note(item.id, undefined);

      if (reply.startsThread !== true)
        attempts.current.set(item.id, { key, words: sentWords(reply) });
      const went = draftOfUndelivered(item, reply);
      writer.update(draftPlace(item, draftsOn), (now) => withTakenBack(now, went));
    },
    [note, writer, draftsOn, letGo],
  );

  const onUndeliveredStart = useCallback(
    (item: InboxItem, start: UndeliveredStart, { why, failed }: Undelivered) => {
      const { text, attachments, clientKey: key } = start;

      if (fromDevice) return;

      undeliveredReplies.set((now) => [
        ...now.filter((each) => each.key !== key),
        {
          key,
          taskId: draftsOn,
          itemId: item.id,
          text,
          attachments,
          files: attachments.length,
          at: Date.now(),
          why,
          failed,
          startsThread: true,
        },
      ]);
    },
    [draftsOn, fromDevice],
  );

  const onDropUndelivered = letGo;

  const asked = useRef(new Set<string>());
  const ids = agents.heldIds;
  useEffect(() => {
    if (ids === undefined) return;

    const unknown = held.items
      .map((item) => item.agentId)
      .filter((agentId) => !ids.includes(agentId) && !asked.current.has(agentId));

    if (unknown.length === 0) return;

    for (const agentId of unknown) asked.current.add(agentId);
    latest.current.onRetryList();
  }, [held.items, ids]);

  const now = useMinute();
  const board = useMemo(() => inboxBoard(items, readerId, now), [items, readerId, now]);

  return {
    board,
    reading: (active || byFeed) && !held.drawn && !failed,
    read,
    drawn: held.drawn,
    failed,
    onRetry,
    whole,
    sending,
    pendingReplies: pendingShown,
    sentOn,
    queuedOn,
    undelivered,
    onRetryUndelivered,
    onEditUndelivered,
    onUndeliveredStart,
    onDropUndelivered,
    notes,
    onDropNote,
    onAcknowledge,
    onMessage,
    images,
  };
}

interface DraftScopeOf {
  readonly taskId: string | undefined;
}

export function useInboxDraftsLetGo(
  control: Pick<HeldTaskInboxControl, "board" | "drawn" | "whole">,
  scope: DraftScopeOf,
): void {
  const { taskId } = scope;
  const standings = useInboxDraftStandings();
  const { drop, update } = useDraftWriter();
  const { board, drawn, whole } = control;
  const items = useMemo(() => [...board.open, ...board.settled], [board]);
  useEffect(() => {
    if (!drawn || taskId === undefined) return;
    const covered = standings.filter(({ place }) => place.taskId === taskId);

    const gone =
      whole === undefined
        ? []
        : covered.filter((kept) => !whole.some((item) => item.id === kept.place.itemId));

    const lapsed = covered.filter((kept) => {
      const item = items.find((each) => each.id === kept.place.itemId);

      return (
        item !== undefined && caughtUp(item, kept) && !picksStandOn(kept.revision, kept.picks, item)
      );
    });

    for (const kept of lapsed) update(kept.place, withoutPicks);

    if (gone.length > 0) drop((place) => gone.some((kept) => Equal.equals(kept.place, place)));
  }, [drawn, items, whole, taskId, standings, drop, update]);
}

function useInboxCardDrafts(
  control: Pick<HeldTaskInboxControl, "board">,
  scope: DraftScopeOf,
): InboxCardDrafts {
  const draftsOn = scope.taskId ?? null;
  const drafts = useInboxDraftsBeside(draftsOn);
  const writer = useDraftWriter();
  const { board } = control;
  const items = useMemo(() => [...board.open, ...board.settled], [board]);

  const draftOf = useCallback(
    (item: InboxFields): InboxDraft => {
      const found = drafts.find((each) => each.place.itemId === item.id);

      const now =
        found === undefined
          ? undefined
          : writer.heldAt((place) => Equal.equals(place, found.place));

      const kept = now === undefined ? undefined : draftOfItem(now, item);

      return kept === undefined
        ? EMPTY_INBOX_DRAFT
        : {
            choices: kept.choices,
            values: kept.values,
            note: kept.text,
            attachments: kept.attachments,
            steps: kept.steps,
            press: kept.press,
          };
    },
    [drafts, writer],
  );

  const placeOf = useCallback((item: InboxFields) => draftPlace(item, draftsOn), [draftsOn]);

  const drafted = drafts.some((kept) =>
    items.some((item) => item.id === kept.place.itemId && !holdsNothing(draftOfItem(kept, item))),
  );

  const onDraft = useCallback(
    (item: InboxFields, draft: InboxDraft) =>
      writer.update(draftPlace(item, draftsOn), (was) => ({
        ...was,
        revision: item.revision,
        text: draft.note,
        choices: draft.choices,
        values: draft.values,
        attachments: draft.attachments,
        steps: draft.steps,
        press: draft.press,
      })),
    [writer, draftsOn],
  );

  const onPicks = useCallback(
    (item: InboxFields, picks: InboxPicks) =>
      writer.update(draftPlace(item, draftsOn), (was) => ({
        ...was,
        revision: item.revision,
        choices: picks.choices,
        values: picks.values,
        steps: picks.steps,
        press: picks.press,
      })),
    [writer, draftsOn],
  );

  const onHeld = useCallback(
    (item: InboxFields, next: Parameters<HeldUpdate>[0]) =>
      heldUpdateOver<Draft>((moved) => writer.update(draftPlace(item, draftsOn), moved))(next),
    [writer, draftsOn],
  );

  return { draftOf, placeOf, drafted, onDraft, onPicks, onHeld };
}
