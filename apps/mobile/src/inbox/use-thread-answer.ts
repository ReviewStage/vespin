/**
 * use-thread-answer.ts -- a thread's answer as the app holds and sends it: the draft on its box, kept for the thread whatever screen draws it, and each answer, reply, and resolve drawn at once and taken back where the service refused it.
 *
 * What a draft sends is the panel's own reading (`@repo/features/inbox-draft`'s
 * `inboxThreadSend`), sent on the host's act port as the panel sends it: a
 * reply, carrying the open ask's answer where the draft holds one, as
 * `AGENTS_INBOX_MESSAGE`, and a resolve as `AGENTS_INBOX_CLOSE`. Each send is
 * drawn over the thread the moment it is pressed (`inboxSendingDrawn`), so
 * the list and the thread read it settled at once, and stands until a read
 * carries it. A reply or a thread's start refused, or one no answer came
 * back for, which may have reached the agent all the same, never goes back
 * into the box: it stays at the thread's foot marked Not delivered
 * (`undelivered.ts`, `@repo/features/inbox-undelivered`), as the panel keeps
 * it, with Retry, which sends it again under the key it went under so the
 * service takes it once, Edit, which takes its words, pictures, and picks
 * back into the box, and Delete; a refusal also says why in the box's head,
 * and the phone buzzes as a refusal does. A read holding a message under its
 * key settles it, since that one went.
 * The box's next send may start a new thread with the thread's agent
 * instead (`AGENTS_INBOX_START`), as the panel's "Send as a new thread to"
 * does: its words the thread's first message, the new thread opened once
 * the service took it, and the box replying again after.
 * A resolve that went, and a notice's Got it, which nods to it with nothing
 * written (`AGENTS_INBOX_ANSWER`), say so in the app's one notice with Undo
 * (`useSettleUndo`), in the panel's words, which takes the settle back by
 * the key it went under (`AGENTS_INBOX_TAKE_BACK`), the thread open again.
 * Note that the drafts and the sends are kept in one store beside the
 * screens rather than in a screen's state, so folding or unfolding the
 * iPhone Duo, which draws the thread on another screen, keeps both.
 *
 * A notification's action, a decide's option or a reply typed in place,
 * opens the app on its thread and is held here (`pressFromNotification`)
 * until the thread's box stands, which sends it once as though it were
 * pressed there, so it is drawn, refused, and buzzed as any send is. An
 * option whose ask is no longer the thread's open one is let go unsent.
 */

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { missingWords } from "@repo/features/inbox-ask-words";
import { type InboxFields, type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import {
  type DraftEnd,
  EMPTY_INBOX_DRAFT,
  fieldValueOf,
  type InboxDraft,
  inboxDraftCarried,
  inboxMissing,
  inboxThreadSend,
  withChoice,
} from "@repo/features/inbox-draft";
import {
  acknowledgedOnOpen,
  awaitsNod,
  holderTask,
  type InboxAnyHolder,
  knownAsk,
} from "@repo/features/inbox-list-model";
import { INBOX_PUSH_PRESS, type InboxPushPress } from "@repo/features/inbox-push-wire";
import {
  filesLost,
  UNHEARD_UNDELIVERED,
  type UndeliveredReply,
  undeliveredDraft,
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
  acknowledgedWords,
  NOT_ACKNOWLEDGED,
  NOT_RESOLVED,
  RESOLVE_UNTAKEN,
  resolvedWords,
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
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { actRefusalSentence } from "@repo/host/contract";
import {
  BUZZ,
  buzz,
  type HeldValue,
  heldValue,
  NOTICE_KIND,
  useFailureNotices,
  useHeldValue,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { replyLetGo, replyPressed } from "../reply-drawn.js";
import { useWrite } from "../use-write.js";
import {
  dropUndelivered,
  keepUndelivered,
  settleUndelivered,
  undeliveredLine,
  undeliveredOnItem,
  useUndelivered,
} from "./undelivered.js";

/** What the app holds of one thread: the draft on its box, the sends not yet carried by a read, by key, what its last refused send said, and a notification's action not yet sent. */
interface ThreadHeld {
  readonly draft: InboxDraft;
  readonly sending: ReadonlyMap<string, InboxSending>;
  readonly note: string | undefined;
  readonly pressed?: InboxPushPress;
  /** Whether the box's next send starts a new thread with the thread's agent rather than replying. */
  readonly asNew?: boolean;
  /** Whether the box's next plain reply on a Manager's ask goes to the chat's top too (`broadcast`), as its Also send to chat ticks it; let go once a reply goes. */
  readonly alsoSend?: boolean;
  /** The key the last thread start went under, its words and its pictures, which a start of the same words and pictures goes under again, so a retry starts one thread. */
  readonly started?: {
    readonly key: string;
    readonly words: string;
    readonly attachments: readonly AgentAttachment[];
  };
  /** The key of the Got it out, which takes Got it off the thread while it is out, as the host draws the thread settled once it goes, and sends nothing on a second press. */
  readonly nodding?: string | undefined;
  /** The key of the thread's start out, which a start that did not go stands under and Retry sends again, so its line steps aside while it goes. */
  readonly startOut?: string | undefined;
  /** The reply Edit took back into the box, by what it sends, which a send of the same goes under again, so a reply that landed unheard is taken once. */
  readonly edited?: { readonly key: string; readonly words: string } | undefined;
  /** The keys of the replies the service took, which a list row stops drawing once newer messages pass them (`inboxRowSendingDrawn`), while their bytes stay in `sending` for the thread's files. */
  readonly taken?: ReadonlySet<string>;
}

/** No reply the service took yet. */
const NONE_TAKEN: ReadonlySet<string> = new Set();

/** A thread the app holds nothing of. */
const NOTHING_HELD: ThreadHeld = { draft: EMPTY_INBOX_DRAFT, sending: new Map(), note: undefined };

/** What a refused reply says, by why it was refused, in the panel's words. */
export function refusedWords(failure: AgentCallFailure): string {
  if (failure === AGENT_CALL_FAILURE.NOT_FOUND) return "This agent no longer exists.";

  if (failure === AGENT_CALL_FAILURE.UNANSWERED) return "No answer came back. Try again.";

  return "The message could not be sent. Try again.";
}

/** What a settle's Undo notice says it did, and what its take-back says where the service did not take it, in the panel's words: a resolve's, or a Got it's. */
export const SETTLE = {
  RESOLVE: { words: resolvedWords, untaken: RESOLVE_UNTAKEN },
  ACKNOWLEDGE: { words: acknowledgedWords, untaken: ACKNOWLEDGE_UNTAKEN },
} as const;

export type Settle = (typeof SETTLE)[keyof typeof SETTLE];

/** The label of the open ask's first number field whose words read as no number, which the box holds the answer back for; none where every number reads. */
function unreadableNumber(thread: readonly InboxMessage[], draft: InboxDraft): string | undefined {
  const ask = openAskOf(thread)?.ask;

  if (ask === undefined || !knownAsk(ask) || ask.type !== INBOX_ASK.ANSWER) return undefined;

  return ask.fields?.find(
    (field) =>
      field.type === INBOX_FIELD.NUMBER && Predicate.isString(fieldValueOf(draft, field.label)),
  )?.label;
}

/** What the box says of a number field whose words read as no number. */
function unreadableWords(label: string): string {
  return `Write a number in ${label}.`;
}

/** Whether the draft holds no words and no pictures. */
function emptyDraft(draft: InboxDraft): boolean {
  return draft.note.trim() === "" && draft.attachments.length === 0;
}

/** Whether two starts carry the same pictures, each by its name and bytes, in the same order. */
function samePictures(one: readonly AgentAttachment[], other: readonly AgentAttachment[]): boolean {
  return (
    one.length === other.length &&
    one.every((each, at) => each.name === other[at]?.name && each.data === other[at]?.data)
  );
}

/** What a reply sends: its words and pictures, the answer it carries, and the notice's revision it settles. */
interface ReplySent {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  /** Whether it goes to the Manager's chat's top too, which only a plain reply does. */
  readonly broadcast?: true | undefined;
}

/** The words a reply is known by, which the same reply sent again after Edit is known by too, so it goes under the same key. */
function sentWords({ text, attachments, answers, broadcast }: ReplySent): string {
  // Note that whether it went to the chat's top too is part of it, so one Edit sends there after all goes under a key of its own, which the service would take as the same reply again under the old one.
  return JSON.stringify([
    text,
    attachments.map(({ name, data }) => [name, data]),
    answers,
    broadcast === true,
  ]);
}

/** Whether a refusal the act threw is the host's or the service's, said in a sentence, rather than a send no answer came back for. */
function heardRefusal(cause: unknown): boolean {
  return actRefusalSentence(cause) !== undefined;
}

/** The draft a notification's action sends on the thread: its option on the ask it answers, while that ask is still the open one, or its words; none otherwise. */
function pressedDraft(
  thread: readonly InboxMessage[],
  press: InboxPushPress,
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

/* ----- The store ----- */

/**
 * Every thread the app holds something of, by its item's id, each held on
 * its own, so a key typed in one thread's box tells only the screens that
 * read that thread's holding, and of them only those whose selected field
 * moved, the composer reading the draft alone.
 */
const threads = new Map<string, HeldValue<ThreadHeld>>();

/** What a list row draws of a thread: the sends it has out and the replies the service took. */
interface ThreadSends {
  readonly sending: ThreadHeld["sending"];
  readonly taken: ReadonlySet<string>;
}

/**
 * The sends out on every thread with one out, by its item's id, which the
 * lists and the counts read (`useSendsDrawn`, `useSendsDrawnOnRows`). Note
 * that it moves only as a send does, never as a draft's words do, so a key
 * typed in a reply draws no list or count again.
 */
const sends = heldValue<ReadonlyMap<string, ThreadSends>>(new Map());

/** The thread's own holding, held from nothing the first time it is asked for. */
function heldOf(itemId: string): HeldValue<ThreadHeld> {
  const kept = threads.get(itemId);

  if (kept !== undefined) return kept;
  const made = heldValue(NOTHING_HELD);
  threads.set(itemId, made);

  return made;
}

/** What the app holds of the thread now. */
function heldNow(itemId: string): ThreadHeld {
  return threads.get(itemId)?.read() ?? NOTHING_HELD;
}

/** A file a reply sent from the phone on `itemId` carries, by its attachment, as the thread draws it from the reply's own bytes, before a read carries the reply and after, under the attachment `thread` names it by; none for any other. */
export function pendingThreadFile(
  itemId: string,
  attachmentId: string,
  thread: readonly InboxMessage[] | undefined,
): InboxHeldFile | undefined {
  const sending = heldNow(itemId).sending.values();

  // Note that a reply that did not go draws its pictures from the bytes it still holds, as one on its way does.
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

/** The store with the thread's holding changed as `change` says, and its sends, where they moved, told to the lists. */
function hold(itemId: string, change: (was: ThreadHeld) => ThreadHeld): void {
  const thread = heldOf(itemId);
  const was = thread.read();
  const next = change(was);
  thread.set(next);

  if (next.sending === was.sending && next.taken === was.taken) return;
  const out = sends.read();

  // Note that a thread with nothing out stands in no list's sends, so the lists draw their reads as they stand while no send is out anywhere.
  if (next.sending.size === 0) {
    if (!out.has(itemId)) return;
    const rest = new Map(out);
    rest.delete(itemId);
    sends.set(rest);

    return;
  }

  sends.set(new Map(out).set(itemId, { sending: next.sending, taken: next.taken ?? NONE_TAKEN }));
}

/**
 * The thread `itemId`'s box as a swap carries a draft in and out of it
 * (`carryDraft`): its words and files taken off its draft, an ask's picks
 * staying, and room for carried ones while it holds none of its own.
 */
export function threadDraftEnd(itemId: string): DraftEnd {
  const draftOf = () => heldNow(itemId).draft;

  return {
    room: () => inboxDraftCarried(draftOf()) === undefined,
    take: () => {
      const carried = inboxDraftCarried(draftOf());

      if (carried === undefined) return undefined;
      // Note that Also send to chat goes with the words it was ticked for, so a swap never changes where the reply goes.
      const alsoSend = heldNow(itemId).alsoSend === true;

      hold(itemId, (was) => ({
        ...was,
        draft: { ...was.draft, note: "", attachments: [] },
        alsoSend: false,
      }));

      return alsoSend ? { ...carried, alsoSend } : carried;
    },
    lay: (carried) =>
      hold(itemId, (was) => ({
        ...was,
        draft: { ...was.draft, note: carried.words, attachments: carried.files },
        alsoSend: carried.alsoSend === true,
      })),
  };
}

/**
 * The store with each close a read carries let go: one on a thread the read
 * holds settled. Note that a close the host took may only be queued, and the
 * host draws it over its own reads until it goes, and takes it back where
 * its retry is refused, so the thread reads open again rather than stand
 * closed by a send the app no longer has out.
 */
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

/** The store with the thread's closes let go, as its Undo asks, so the thread is drawn as the host draws the take-back rather than closed by a send taken back. */
function letGoCloses(itemId: string): void {
  if (!threads.has(itemId)) return;
  hold(itemId, (was) => ({
    ...was,
    sending: new Map(
      [...was.sending].filter(([, sending]) => sending.kind !== INBOX_SENDING.CLOSE),
    ),
  }));
}

/** Holds a notification's action for its thread's box to send once it stands, in place of any held before it. */
export function pressFromNotification(press: InboxPushPress): void {
  hold(press.itemId, (was) => ({ ...was, pressed: press }));
}

/* ----- Reads ----- */

/** The account signed in, as an answer or a resolve names who gave it; none while none is. */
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

/**
 * The groups with the reader's sends still out drawn on their rows, as
 * `useSendsDrawn` draws them on whole items: each send drawn over the thread
 * the row's digest carries (`inboxRowDrawn`), so a reply stands as the
 * thread's latest words and a close settles it, at once. A send is taken as
 * landed once a row's latest messages hold one under its key, since a
 * reply lands as the thread's latest message, and a reply the service took
 * is drawn no more once newer messages pass it (`inboxRowSendingDrawn`).
 */
export function useSendsDrawnOnRows<Group extends { readonly items: readonly InboxRow[] }>(
  groups: readonly Group[],
): readonly Group[] {
  const store = useHeldValue(sends);
  const reader = useReader();
  useEffect(() => {
    const items = groups.flatMap((group) => group.items);
    letGoCarriedCloses(items);
    settleUndelivered(items.map((row) => ({ id: row.id, thread: row.digest.tail })));
  }, [groups]);

  return useMemo(() => {
    if (store.size === 0) return groups;

    return groups.map((group) => {
      if (!group.items.some((item) => (store.get(item.id)?.sending.size ?? 0) > 0)) return group;

      return {
        ...group,
        items: group.items.map((row) => {
          const held = store.get(row.id);

          return held === undefined
            ? row
            : inboxRowSendingDrawn(row, [...held.sending.values()], held.taken, reader);
        }),
      };
    });
  }, [groups, store, reader]);
}

/**
 * The reader's sends drawn over the threads they were sent on, so the list,
 * the badge, and the thread read each settled the moment it is pressed; a
 * thread with nothing out stands as the read holds it.
 */
export function useSendsDrawn<Group extends { readonly items: readonly InboxItem[] }>(
  groups: readonly Group[],
): readonly Group[] {
  const store = useHeldValue(sends);
  const reader = useReader();
  useEffect(() => {
    const items = groups.flatMap((group) => group.items);
    letGoCarriedCloses(items);
    // Note that a reply that did not go is taken as sent once a read holds a message under its key, since one no answer came back for may have landed.
    settleUndelivered(items);
  }, [groups]);

  return useMemo(() => {
    if (store.size === 0) return groups;

    return groups.map((group) => {
      if (!group.items.some((item) => (store.get(item.id)?.sending.size ?? 0) > 0)) return group;

      return {
        ...group,
        items: group.items.map((item) => {
          const sending = store.get(item.id)?.sending;

          return sending === undefined
            ? item
            : inboxSendingDrawn(item, [...sending.values()], reader);
        }),
      };
    });
  }, [groups, store, reader]);
}

/** A thread as it is drawn with the reader's replies on it that did not go, and those replies. */
export interface UndeliveredShown {
  /** The item with each reply that did not go at its thread's foot, as the reader's own message under its key (`withUndelivered`). */
  readonly item: InboxItem;
  /** The replies on it that did not go, in the order they failed, but for those a read holds under their keys already and one Retry has on its way, which stands on the thread as sending meanwhile. */
  readonly lines: readonly UndeliveredReply[];
}

/** The reader's replies on `item` that did not go, and the item as its thread draws them, at its foot marked Not delivered. */
export function useUndeliveredShown(item: InboxItem): UndeliveredShown {
  const reader = useReader();
  const all = useUndelivered(reader?.userId);
  // Note that only the thread's sends and its start out are read, so a key typed in its box never draws the thread's page again.
  const thread = heldOf(item.id);
  const sending = useHeldValue(thread, (held) => held.sending);
  const startOut = useHeldValue(thread, (held) => held.startOut);

  return useMemo(() => {
    const out = (key: string) =>
      sending.has(key) ||
      startOut === key ||
      (item.thread ?? []).some(({ id, clientKey }) => id === key || clientKey === key);

    const lines = undeliveredOn(all, item.id, out);

    return { item: withUndelivered(item, lines, reader), lines };
  }, [item, all, sending, startOut, reader]);
}

/* ----- Undo ----- */

/** A thread a settle went on, and the key it went under, by which its Undo takes it back. */
export interface SettledThread {
  readonly item: InboxFields;
  readonly key: string;
}

/** Whether a take-back the service answered took the settle back, an unreached one counting as not. */
function tookBack(
  answer: { readonly outcome: TookBack } | { readonly failure: unknown },
): TookBack {
  return "failure" in answer ? TOOK_BACK.UNREACHED : answer.outcome;
}

/**
 * Says a settle in the app's one notice, as it is pressed, the thread by its title or
 * the threads by how many, or in `words` where the caller says it otherwise,
 * such as how many went of several, with Undo, which takes each back by the
 * key it went under, as the panel's toast does: the threads open again,
 * waiting on the reader; or, where the service did not take one back, says
 * why, with Try again where no take-back was reached. Answers how to
 * withdraw the notice, for a settle the service then refused, which lets it
 * go only while it still stands.
 */
export function useSettleUndo(): (
  threads: readonly SettledThread[],
  settle: Settle,
  words?: string,
) => () => void {
  const notices = useFailureNotices();
  const acts = useHostActs();
  const write = useWrite();

  return useCallback(
    (threads, settle, words) => {
      // Note that every take-back goes as one write, so several answer with one buzz and one notice rather than one each, and that Try again sends again only those no answer reached.
      const takeBack = () => {
        for (const { item } of threads) letGoCloses(item.id);
        let unreached = threads;
        // Note that what the service answered stays among the outcomes a Try again is read with, so a refusal it said is said again rather than hidden by a later take-back that went.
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
            // Note that only a take-back the service never answered offers Try again, under the same keys; one it refused never takes.
            retry: (outcomes) => outcomes.includes(TOOK_BACK.UNREACHED),
            went: BUZZ.SUCCESS,
          },
        );
      };

      return notices.say({
        kind: NOTICE_KIND.DONE,
        words: words ?? settle.words(threads.map(({ item }) => item)),
        undo: takeBack,
      });
    },
    [notices, acts, write],
  );
}

/* ----- The thread's box ----- */

/** What a box draws of the draft it holds: the draft, and whether its Send stands lit and reads Got it. */
export interface ThreadDraftShown {
  readonly draft: InboxDraft;
  /** Whether Send stands lit with no words typed: the draft holds an answer to send, or a number whose words a press says read as none. */
  readonly answerReady: boolean;
  /** Whether the box's Send reads Got it, as the panel's does: a notice open, asking nothing, that opening did not settle (`acknowledgedOnOpen`), the box empty, and no Got it out, so a press takes it away at once until the host draws the thread settled. */
  readonly nods: boolean;
}

/**
 * A thread's box as its screen presses it. Note that it holds no draft: the
 * composer reads that itself (`useThreadDraft`), so a key typed in the box
 * draws the box again and never the screen around it.
 */
export interface ThreadAnswer {
  /** The thread's item's id, whose draft the box reads. */
  readonly itemId: string;
  /** What a box holding `draft` draws (`useThreadDraft`). */
  readonly shownWith: (draft: InboxDraft) => Omit<ThreadDraftShown, "draft">;
  /** Sets the draft, or changes it from the one the box holds now, which a change that lands later, such as the photo picker's, reads rather than the draft it was opened on. */
  readonly onDraft: (draft: InboxDraft | ((now: InboxDraft) => InboxDraft)) => void;
  /** What the box's last send said where it did not go: what the answer lacks, or the refusal. */
  readonly note: string | undefined;
  /** Sends what the draft holds, or the draft given, such as one Mark done was just pressed on; or says what it lacks. Answers whether it sent. */
  readonly send: (pressed?: InboxDraft) => boolean;
  /** Resolves the thread without an answer, with Undo once it went. */
  readonly resolve: () => void;
  /** Settles the notice with Got it, messaging nobody, with Undo once it went; the empty box's Send. */
  readonly acknowledge: () => void;
  /** Whether the box's next send starts a new thread with the thread's agent, as the panel's "Send as a new thread to" asks. */
  readonly asNew: boolean;
  readonly setAsNew: (asNew: boolean) => void;
  /** Whether the box's next plain reply goes to the Manager's chat's top too, which its Also send to chat ticks, and its change. */
  readonly alsoSend: boolean;
  readonly setAlsoSend: (alsoSend: boolean) => void;
  /**
   * The box's Send, on the words it took out of the field: a new thread's
   * start where the box starts one, Got it where the box holds nothing to
   * send and the notice waits on a nod, and else a reply of those words
   * with the rest of the draft as it stands now. Answers whether it took
   * the words (`ComposerSend`).
   */
  readonly sendTyped: (typed: string) => boolean;
  /** Sends a reply that did not go again under the key it went under; none where a relaunch took its pictures, which Edit attaches again. */
  readonly retryUndelivered: (key: string) => void;
  /** Takes a reply that did not go back into the box, ahead of what was typed since, to send again. */
  readonly editUndelivered: (key: string) => void;
  /** Lets go of a reply that did not go. */
  readonly deleteUndelivered: (key: string) => void;
}

/** The new threads out, by the item's id, so a second start waits for the first's answer rather than racing it for the box's words. */
const starting = new Set<string>();

/**
 * The box of the thread `listed` stands for: its draft, and its Send, Got
 * it, Resolve, and the start of a new thread with its agent, which
 * `onStarted` opens. Opening the reader's own notice acknowledges it, as
 * the panel's open does (`useNodOnOpen`): once for each revision each time
 * it is shown, messaging nobody and offering no Undo, since opening was the
 * nod, and never while the box holds words or pictures, which stay a reply
 * to send. A box glanced at rather than opened, such as an Inbox feed
 * card's, nods to nothing and leaves a notification's action to the thread's
 * own box; its draft and its sends are the thread's one hold all the same,
 * so a reply from the card and one from the thread's page go as one box's.
 */
export function useThreadAnswer(
  listed: {
    readonly holder: InboxAnyHolder;
    readonly item: InboxItem;
    readonly reading?: true;
    /** Whether the box stands where the thread was not opened, such as a feed card's. */
    readonly glance?: true;
  },
  readerId: string | undefined,
  onStarted?: (itemId: string) => void,
): ThreadAnswer {
  const acts = useHostActs();
  const write = useWrite();
  const settled = useSettleUndo();
  const { item } = listed;
  const itemId = item.id;
  // Note that each field the box's acts read is selected on its own, and the draft never, so a key typed in the box draws none of them again.
  const holding = heldOf(itemId);
  const note = useHeldValue(holding, (held) => held.note);
  const asNew = useHeldValue(holding, (held) => held.asNew === true);
  const alsoSend = useHeldValue(holding, (held) => held.alsoSend === true);
  const nodding = useHeldValue(holding, (held) => held.nodding);
  const notified = useHeldValue(holding, (held) => held.pressed);
  const thread = item.thread ?? [];
  // Note that a thread whose kept messages are still being read stands with only the messages its row carries, so nothing that answers among them goes until they load.
  const reading = listed.reading === true;
  const glance = listed.glance === true;

  const onDraft = useCallback(
    (next: InboxDraft | ((now: InboxDraft) => InboxDraft)) =>
      hold(itemId, (was) => ({
        ...was,
        draft: Predicate.isFunction(next) ? next(was.draft) : next,
        note: undefined,
      })),
    [itemId],
  );

  // A send let go once refused, for the resolve whose draft stands on the box: the draft back, ahead of nothing typed since, and the refusal said.
  const refuse = (key: string, sent: InboxDraft, words: string) => {
    hold(itemId, (was) => {
      const sending = new Map(was.sending);
      sending.delete(key);

      // Note that pictures attached since count as typed, so a refusal never takes them off.
      const typed = emptyDraft(was.draft) ? sent : was.draft;

      return { ...was, draft: typed, sending, note: words };
    });
  };

  // Note that a reply that did not go stays at the thread's foot under its key, never back in the box, with why: the refusal's words, which the box says too, or that no answer came back, which only its mark says.
  const undelivered = (line: Omit<UndeliveredReply, "why">, words: string, heard: boolean) => {
    replyLetGo(line.key);
    hold(itemId, (was) => {
      const sending = new Map(was.sending);
      sending.delete(line.key);

      return { ...was, sending, note: heard ? words : was.note };
    });

    if (readerId !== undefined)
      keepUndelivered(readerId, { ...line, why: heard ? words : UNHEARD_UNDELIVERED });
  };

  // A reply sent under `key`, drawn at the thread's foot at once, and kept Not delivered where it did not go.
  const sendReply = (sent: ReplySent, key: string, at: number) => {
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
      broadcast: sent.broadcast,
      at,
    };

    let heard = true;
    write(
      () =>
        acts[ACT_KIND.AGENTS_INBOX_MESSAGE]({
          itemId,
          text: sent.text,
          ...(sent.attachments.length === 0 ? undefined : { attachments: [...sent.attachments] }),
          ...(sent.answers === undefined ? undefined : { answers: sent.answers }),
          ...(sent.revision === undefined ? undefined : { revision: sent.revision }),
          ...(sent.broadcast === true ? { broadcast: true } : undefined),
          clientKey: key,
        }).then(
          (answer) => {
            heard = !("failure" in answer) || answer.failure !== AGENT_CALL_FAILURE.UNANSWERED;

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
        inPlace: (words) => undelivered(line, words, heard),
        went: BUZZ.SUCCESS,
        done: () => {
          dropUndelivered(key);
          // Note that the reply stays in `sending`, whose bytes the thread's files read, but its row stops drawing it once newer messages pass it.
          hold(itemId, (was) => ({ ...was, taken: new Set(was.taken).add(key) }));
        },
      },
    );
  };

  const send = (pressed?: InboxDraft) => {
    // Note that a send pressed before the thread's messages load holds the box as it stands, since its ask, and what an answer to it must fill, stand among them.
    if (reading) return false;
    const sending = pressed ?? heldNow(itemId).draft;
    const unreadable = unreadableNumber(thread, sending);

    if (unreadable !== undefined) {
      hold(itemId, (was) => ({ ...was, note: unreadableWords(unreadable) }));
      buzz(BUZZ.WARNING);

      return false;
    }

    const message = inboxThreadSend(thread, sending);

    if (message === undefined) {
      const missing = inboxMissing(thread, sending);
      hold(itemId, (was) => ({
        ...was,
        note: missing === undefined ? undefined : missingWords(missing),
      }));
      buzz(BUZZ.WARNING);

      return false;
    }

    // Note that only a plain reply goes to the chat's top too, never one carrying an answer, as the service keeps it only there.
    const broadcast = heldNow(itemId).alsoSend === true && message.answers === undefined;

    const sent = {
      ...message,
      revision: awaitsNod(inboxRowOf(item)) ? item.revision : undefined,
      ...(broadcast ? { broadcast: true as const } : undefined),
    };

    // Note that the reply Edit took back, sent again as it was, goes under the key it went under, so one that landed unheard is taken once.
    const edited = heldNow(itemId).edited;
    const key = edited?.words === sentWords(sent) ? edited.key : randomUUID();
    // Note that the box lets go of what it sent at once and never takes it back.
    hold(itemId, ({ edited: _sent, ...was }) => ({
      ...was,
      draft: EMPTY_INBOX_DRAFT,
      alsoSend: false,
    }));
    sendReply(sent, key, Date.now());

    return true;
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
    // Note that the resolve says so with its Undo as it is pressed, since its Undo goes by the key it is sent under, and the notice is withdrawn where the service refuses it.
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
      },
    );
  };

  // Got it nods at the revision drawn, so an agent's change since is never settled unseen; one settled first by someone else is passed over quietly, with no Undo, since what was asked already stands. Note that a nod sent on opening buzzes nothing and offers no Undo, as the panel's open nod does, since no person pressed for it.
  const nod = (opened: boolean) => {
    if (heldNow(itemId).nodding !== undefined) return;
    const key = randomUUID();
    let taken = false;
    // Note that a Got it's refusal and its letting go touch the box only while the Got it out is still this one.
    const ours = () => heldNow(itemId).nodding === key;
    hold(itemId, (was) => ({ ...was, note: undefined, nodding: key }));
    // Note that a pressed Got it says so with its Undo at once, withdrawn where it did not go or someone else settled the thread first.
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

      if (!went || !taken) withdraw();
    });
  };

  const acknowledge = () => nod(false);
  const settlesOnOpen = acknowledgedOnOpen(inboxRowOf(item), readerId);

  // Opening the reader's own notice acknowledges it, once for each revision shown, as the panel's open does.
  const noddedOn = useRef<{ readonly id: string; readonly revision: number } | undefined>(
    undefined,
  );

  useEffect(() => {
    // Note that nothing is settled until the reader is known and the thread's messages are read, so neither a teammate's notice nor one whose open ask has not loaded is acknowledged.
    if (readerId === undefined || reading || glance) return;
    const was = noddedOn.current;

    if (was !== undefined && was.id === itemId && was.revision === item.revision) return;
    noddedOn.current = { id: itemId, revision: item.revision };

    // Note that a notice opened while its box holds a draft is left waiting until it is opened again, so a box emptied of its draft never settles it under the reader's hands.
    if (settlesOnOpen && emptyDraft(heldNow(itemId).draft)) nod(true);
  }, [itemId, item.revision, readerId, reading, glance, settlesOnOpen]);

  const setAsNew = useCallback(
    (on: boolean) => hold(itemId, (was) => ({ ...was, asNew: on, note: undefined })),
    [itemId],
  );

  const setAlsoSend = useCallback(
    (on: boolean) => hold(itemId, (was) => ({ ...was, alsoSend: on })),
    [itemId],
  );

  // A thread's start under `key`, its words and pictures the new thread's first message, kept Not delivered where it did not go and opened once the service took it. One start is out at a time, as one Got it is.
  const startUnder = (text: string, attachments: readonly AgentAttachment[], key: string) => {
    if (starting.has(itemId)) return;
    starting.add(itemId);
    const at = undeliveredLine(key)?.at ?? Date.now();
    let startedId: string | undefined;
    let heard = true;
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
        // Note that a start that did not go stays on the thread marked as a new thread, never back in the box, so a later Send never posts its words as a reply.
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
      hold(itemId, ({ startOut: _out, ...was }) => was);

      if (!went || startedId === undefined || heldNow(itemId).started?.key !== key) return;
      hold(itemId, ({ started: _sent, ...was }) => ({ ...was, asNew: false }));
      onStarted?.(startedId);
    });
  };

  // Note that the same words and pictures sent again go under the key they went under, so a retry starts one thread, and a start whose pictures changed goes under a new key, which the service would refuse under the old one. The box lets go of its words at once, as a reply does.
  const start = (sending: InboxDraft): boolean => {
    const text = sending.note.trim();

    if (text === "" || starting.has(itemId)) return false;
    // The pictures the box holds go as the new thread's first message's, as the panel's start carries its files.
    const { attachments } = sending;
    const before = heldNow(itemId).started;

    const key =
      before?.words === text && samePictures(before.attachments, attachments)
        ? before.key
        : randomUUID();

    hold(itemId, (was) => ({ ...was, draft: { ...was.draft, note: "", attachments: [] } }));
    startUnder(text, attachments, key);

    return true;
  };

  // Whether a box holding `held` reads Got it: see `nods`. Note that a glanced box offers it on a notice opening would settle, since glancing settles none.
  const nodsOn = (held: InboxDraft) =>
    !asNew &&
    nodding === undefined &&
    awaitsNod(inboxRowOf(item)) &&
    (glance || !settlesOnOpen) &&
    emptyDraft(held);

  // Note that the draft is read from the store as it stands at the press, which a send before it already emptied, rather than as the render pressed in held it, so a second press that reaches the box with the first sends nothing again.
  const sendTyped = (typed: string): boolean => {
    const now = heldNow(itemId);
    const sending = { ...now.draft, note: typed };

    if (now.asNew === true) return start(sending);

    if (nodsOn(sending)) {
      acknowledge();

      return true;
    }

    // Note that Send stands on an empty field only for an answer ready, so a press that finds none ready and no words, as one after a send that went, does nothing.
    const ready =
      unreadableNumber(thread, sending) !== undefined ||
      inboxThreadSend(thread, sending) !== undefined;

    if (typed.trim() === "" && !ready) return false;

    return send(sending);
  };

  // Note that a reply goes again after whatever is on its way, as it was, under the key it went under; one a relaunch took the pictures from never goes without them.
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

  // Note that the words taken back and sent again as they were go under the key they went under, so one that landed unheard is taken once; a thread's start goes back as one, the box turned to start a thread.
  const editUndelivered = (key: string) => {
    const line = undeliveredLine(key);

    if (line === undefined) return;
    dropUndelivered(key);
    const went = undeliveredDraft(thread, line);
    hold(itemId, (was) => ({
      ...was,
      draft: undeliveredTakenBack(was.draft, went),
      note: undefined,
      // Note that a reply sent to the chat too comes back with Also send to chat ticked, so sending it again sends it there again.
      alsoSend: line.broadcast === true,
      ...(line.startsThread === true
        ? { asNew: true, started: { key, words: line.text, attachments: line.attachments } }
        : { edited: { key, words: sentWords(line) } }),
    }));
  };

  // A notification's action held for this thread, taken once and sent as though pressed here, once its messages are read, since the ask it answers stands among them.
  useEffect(() => {
    if (notified === undefined || reading || glance) return;
    hold(itemId, ({ pressed: _taken, ...was }) => was);
    const sending = pressedDraft(thread, notified);

    if (sending !== undefined) send(sending);
  }, [notified, reading, glance]);

  return {
    itemId,
    shownWith: (held) => ({
      // Note that a number whose words read as none lights Send too, so its press says why the answer is held back rather than standing dimmed with no word.
      answerReady:
        unreadableNumber(thread, held) !== undefined || inboxThreadSend(thread, held) !== undefined,
      nods: nodsOn(held),
    }),
    onDraft,
    note,
    send,
    resolve,
    acknowledge,
    asNew,
    setAsNew,
    alsoSend,
    setAlsoSend,
    sendTyped,
    retryUndelivered,
    editUndelivered,
    deleteUndelivered: dropUndelivered,
  };
}

/** The draft on `answer`'s box and what the box draws of it, read by the box alone, so a key typed in it draws the box again and nothing around it. */
export function useThreadDraft(answer: ThreadAnswer): ThreadDraftShown {
  const draft = useHeldValue(heldOf(answer.itemId), (held) => held.draft);

  return { draft, ...answer.shownWith(draft) };
}
