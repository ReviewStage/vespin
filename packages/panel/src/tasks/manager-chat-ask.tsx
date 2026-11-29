/**
 * manager-chat-ask.tsx -- a Manager's ask on the chat message it stands on: answered in the message's thread's box while it waits on the reader, held still under the message while it waits on someone else, and as the answer left it once answered.
 *
 * A Manager's chat message whose id is the key of one of that Manager's own
 * Inbox items (`@repo/features/manager-chat-ask`) carries the item's ask.
 * The Manager's page reads its items as its Inbox tab does
 * (`use-task-inbox.ts`) and hands them down by the message they stand on
 * (`ManagerAsksProvider`), so the chat and its threads read the same items
 * the Inbox does, and an answer moves them all together.
 *
 * The message may be a thread's root or a reply in it. In its thread, an
 * open ask waiting on the reader stands in the thread's box exactly as an Inbox thread's box holds it: the Inbox's own
 * box (`inbox-answer-box.tsx`) with the ask's controls over its field, which
 * then asks to "Add a note", and Send answering through the Inbox's answer
 * act with the note beside it (`TaskInboxControl.onMessage`). Once answered,
 * the thread's box is the chat's again, and the answer stands on the
 * message as the Inbox's answered card. An ask waiting on another member
 * stands under the message with nothing to press, saying whom it waits on.
 */

import type { AgentAttachment, AgentSummary } from "@repo/features/agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft, inboxThreadSend } from "@repo/features/inbox-draft";
import {
  FEED_NEED_WORDS,
  type FeedNeed,
  managerThreadNeed,
  THREAD_ASK,
  THREAD_ASK_WORDS,
  type ThreadAskStanding,
  threadAskStanding,
  waitingOnWords,
} from "@repo/features/inbox-feed-model";
import {
  filesLost,
  UNDELIVERED_FILES_LOST,
  UNDELIVERED_WORDS,
  type UndeliveredReply,
} from "@repo/features/inbox-undelivered";
import { INBOX_ASK, type InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  type ChatAsk,
  chatAskOf,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  MessageFailedMark,
  type MetaReasonValue,
  QuietWords,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useQuery } from "@tanstack/react-query";
import { Equal } from "effect";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type DraftPlace, type DraftWriter, useDraftWriter } from "../composer-drafts.js";
import { failureShown } from "../failure-report.js";
import { managerThreadsQuery } from "../live-reads.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import {
  AnsweredCard,
  AskControls,
  DraftQuestion,
  HeldControls,
  sendFromPane,
} from "./inbox-ask-controls.js";
import { MessageWords } from "./inbox-message.js";
import { InboxPictures } from "./inbox-pictures.js";
import { SentWords } from "./skill-chip.js";
import { agentDraftPlace, type UnheardWords } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";
import { useInboxReadMarks, useReadOnOpen } from "./use-inbox-read-marks.js";
import { pendingRepliesOn, type TaskInboxControl, undeliveredRepliesOn } from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";

/** What a Manager's page hands its chat of its asks: its items by the message each stands on, and the Inbox's doors that answer them. */
export interface ManagerAsks {
  /** The Manager's own items that stand on a chat message, root or reply, by the message's id (`chatAsksByMessage`). */
  readonly byMessage: ReadonlyMap<string, InboxItem>;
  /** The Manager's items as its Inbox tab reads and answers them. */
  readonly inbox: TaskInboxControl;
  /** The agents' doors the box's model chip and servers change the Manager through. */
  readonly agents: AgentsControl;
  /** The account reading the chat; none before it is known. */
  readonly readerId: string | undefined;
  /** The Manager's workspace, whose read marks an ask opened moves. */
  readonly workspaceId: string;
}

const ManagerAsksContext = createContext<ManagerAsks | undefined>(undefined);

/** Hands a Manager's chat its asks. */
export const ManagerAsksProvider = ManagerAsksContext.Provider;

/** The ask waiting on the reader that the latest of `messages` carrying one carries; none where none waits on them. */
function readerAskOf(
  asks: ManagerAsks,
  messages: readonly string[],
): Extract<ChatAsk, { kind: typeof CHAT_ASK.READER }> | undefined {
  for (const id of messages.toReversed()) {
    const item = asks.byMessage.get(id);
    const ask = item === undefined ? undefined : chatAskOf(item, asks.readerId);

    if (ask?.kind === CHAT_ASK.READER) return ask;
  }

  return undefined;
}

/** The item the latest of `messages` carrying an ask stands for; none where none carries one. */
function latestItemOf(asks: ManagerAsks, messages: readonly string[]): InboxItem | undefined {
  return messages
    .toReversed()
    .map((id) => asks.byMessage.get(id))
    .find((item) => item !== undefined);
}

/** A Manager thread's mark as its summary and its rule say it: why it needs the reader, in the attention ink, else where its asks stand, muted; none where it needs nothing and asks nothing. */
function threadMarkOf(
  need: FeedNeed | undefined,
  standing: ThreadAskStanding | undefined,
): MetaReasonValue | undefined {
  if (need !== undefined) return { words: FEED_NEED_WORDS[need], tone: STATUS_TONE.ATTENTION };

  switch (standing?.kind) {
    case THREAD_ASK.WAITING_ON:
      return { words: waitingOnWords(standing.waitsOn.name), tone: STATUS_TONE.NEUTRAL };
    case THREAD_ASK.ANSWERED:
      return { words: THREAD_ASK_WORDS.ANSWERED, tone: STATUS_TONE.NEUTRAL };
    default:
      return undefined;
  }
}

/**
 * The mark of the Manager `agentId`'s thread whose `messages` the chat
 * holds, its root first: why it needs the reader by the feed's own rule
 * (`managerThreadNeed`), an ask of it, a mention of them, or a reminder
 * come due, read off its asks and its row of the threads read, so the chat
 * marks a thread exactly where the Inbox counts it; else where its asks
 * stand. None outside a Manager's page.
 */
export function useThreadMark(
  agentId: string,
  messages: readonly string[],
): MetaReasonValue | undefined {
  const asks = useContext(ManagerAsksContext);
  const now = useMinute();
  const root = messages[0];

  const { data: thread } = useQuery({
    ...managerThreadsQuery(asks?.readerId),
    select: (page) => page.threads.find((each) => each.agentId === agentId && each.rootId === root),
  });

  if (asks === undefined) return undefined;

  const items = messages.flatMap((id) => {
    const item = asks.byMessage.get(id);

    return item === undefined ? [] : [inboxRowOf(item)];
  });

  const standing = items.length === 0 ? undefined : threadAskStanding(items, asks.readerId, now);

  return threadMarkOf(managerThreadNeed(thread, items, asks.readerId, now), standing);
}

/** The ask the chat message `messageId` carries, where it stands for the reader; none for a message that asks nothing. */
function useChatAsk(messageId: string): { asks: ManagerAsks; ask: ChatAsk } | undefined {
  const asks = useContext(ManagerAsksContext);
  const item = asks?.byMessage.get(messageId);
  const ask = item === undefined ? undefined : chatAskOf(item, asks?.readerId);

  return asks === undefined || ask === undefined ? undefined : { asks, ask };
}

/**
 * The ask a Manager's message carries, under its words: the answer it was
 * given, or, while it waits on another member, its controls held still and
 * whom it waits on; nothing while it waits on the reader, whose thread's
 * box holds it, nor for a message that asks nothing.
 */
export function ChatMessageAsk({ messageId }: { messageId: string }): React.JSX.Element | null {
  const found = useChatAsk(messageId);

  if (found === undefined || found.ask.kind === CHAT_ASK.READER) return null;
  const { asks, ask } = found;

  // Note that the ask stands inside the item's pictures, so the media its options carry are read and open as in the Inbox.
  return (
    <InboxPictures itemId={ask.item.id} control={asks.inbox.images}>
      <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
        {ask.kind === CHAT_ASK.ANSWERED ? (
          <>
            <AnsweredCard ask={ask.ask} title={ask.item.title} answers={ask.answers} />
            {/* Note that the answer's note and files stand under its card, since an answer in the Inbox writes no message of the chat's. */}
            <MessageWords itemId={ask.item.id} message={ask.reply} images={asks.inbox.images} />
          </>
        ) : (
          <>
            <HeldControls ask={ask.ask} title={ask.item.title} draft={EMPTY_INBOX_DRAFT} />
            <QuietWords>{waitingOnWords(ask.waitsOn.name)}</QuietWords>
          </>
        )}
      </div>
    </InboxPictures>
  );
}

/**
 * Opens a Manager's ask where it is answered: the Manager's page, on
 * Messages, with the thread of the message it stands on open beside the
 * chat, the message brought into view; answers whether `item` was one, so
 * any other item opens as its row opens it.
 */
export function useOpenManagerAsk(
  tasks: Pick<TasksControl, "agentView" | "onRevealMessage">,
): (item: Pick<InboxItem, "agentId" | "key">) => boolean {
  const { agents } = useTaskListCollections();

  return (item) => {
    const message = managerAskMessage(item, agents.get(item.agentId)?.kind);

    if (message === undefined) return false;
    tasks.agentView.onOpen(item.agentId);
    tasks.onRevealMessage(
      { kind: LINK_DESTINATION.MESSAGE, agentId: item.agentId, messageId: message },
      true,
    );

    return true;
  };
}

/** What a reply on its way says beside it. */
export const SENDING = "Sending";

/**
 * What a reply of the reader's that did not go wears beside its words, as
 * the Inbox's thread keeps one: "Not delivered" and the mark whose menu
 * says why and offers Retry, Edit, and Delete, wherever the reply stands.
 */
export function UndeliveredMark({
  inbox,
  item,
  reply,
}: {
  inbox: TaskInboxControl;
  item: InboxItem;
  reply: UndeliveredReply;
}): React.JSX.Element {
  return (
    <>
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.DANGER}>
        {UNDELIVERED_WORDS.NOT_DELIVERED}
      </Text>
      <MessageFailedMark
        label={UNDELIVERED_WORDS.NOT_DELIVERED}
        reason={filesLost(reply) ? UNDELIVERED_FILES_LOST : reply.why}
        replayUnmasked
        groups={[
          [
            // Note that one a relaunch took the files from never goes without them; Edit attaches them again.
            ...(filesLost(reply)
              ? []
              : [
                  {
                    label: UNDELIVERED_WORDS.RETRY,
                    icon: <GLYPH.RETRY />,
                    onSelect: () => inbox.onRetryUndelivered(item, reply.key),
                  },
                ]),
            {
              label: UNDELIVERED_WORDS.EDIT,
              icon: <GLYPH.RENAME />,
              onSelect: () => inbox.onEditUndelivered(item, reply.key),
            },
          ],
          [
            {
              label: UNDELIVERED_WORDS.DELETE,
              icon: <GLYPH.DELETE />,
              danger: true,
              onSelect: () => inbox.onDropUndelivered(reply.key),
            },
          ],
        ]}
        failure={failureShown({
          surface: FAILURE_SURFACE.INBOX_ANSWER,
          cause: FAILURE_CONDITION.NOT_KEPT,
          about: { inboxItemId: item.id },
        })}
      />
    </>
  );
}

/**
 * The reader's answers to the ask on their way, and those that did not go,
 * over the box, since the box lets go of an answer as it is sent and the
 * thread above is the chat's: each its words, "Sending" while it goes, or
 * "Not delivered" and the mark whose menu says why and offers Retry, Edit,
 * and Delete, as the Inbox's thread keeps one (`inbox-pane.tsx`). Note
 * that a Manager's chat holds no message an answer becomes, so its words
 * stand here alone; an Inbox feed's card, whose thread is the item's own,
 * draws them as its thread's last messages instead (`inbox-feed.tsx`).
 */
function AskSends({ inbox, item }: { inbox: TaskInboxControl; item: InboxItem }): ReactNode {
  const pending = pendingRepliesOn(inbox.pendingReplies, item);
  const undelivered = undeliveredRepliesOn(inbox, item);

  if (pending.length === 0 && undelivered.length === 0) return null;

  return (
    <div
      className="flex min-w-0 flex-col gap-tight-gap px-list-inset pb-tight-gap"
      data-chat-ask-sends=""
    >
      {pending.map((reply) => (
        <div key={reply.key} className="flex min-w-0 items-start gap-tight-gap">
          <div className="min-w-0 flex-1">
            <SentWords text={reply.text} />
          </div>
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {SENDING}
          </Text>
        </div>
      ))}
      {undelivered.map((reply) => (
        <div key={reply.key} className="flex min-w-0 items-start gap-tight-gap">
          <div className="min-w-0 flex-1">
            <SentWords text={reply.text} />
          </div>
          <UndeliveredMark inbox={inbox} item={item} reply={reply} />
        </div>
      ))}
    </div>
  );
}

/** An ask waiting on the reader, as the box holding it takes it. */
type ReaderAsk = Extract<ChatAsk, { kind: typeof CHAT_ASK.READER }>["ask"];

/**
 * An Inbox item's box off the Inbox's own pane, as a feed card on a task's
 * thread and a Manager's thread holding an ask draw it, the one way: the
 * Inbox's box, the ask waiting on the reader inside it, its controls
 * over the field, Enter in a field of theirs sending the box.
 */
export function ItemReplyBox({
  inbox,
  agents,
  readerId,
  item,
  ask,
  agent,
  keywords,
  replyScope,
  threadReply = false,
}: {
  inbox: TaskInboxControl;
  agents: AgentsControl;
  readerId: string | undefined;
  item: InboxItem;
  /** The ask waiting on the reader, which the box holds; none where none waits on them. */
  ask: ReaderAsk | undefined;
  agent: AgentSummary | undefined;
  /** The words a dictation into the box, or a field of the ask's, is likely to say. */
  keywords: readonly string[];
  /** The thread whose words the box stands Reply over, quoting them in. */
  replyScope: RefObject<HTMLElement | null>;
  /** Whether the box replies in a Manager's thread, which leaves out what acts on the Manager itself (`threadReplyBox`). */
  threadReply?: boolean | undefined;
}): React.JSX.Element {
  const pane = useRef<HTMLDivElement>(null);
  // Note that an ask of words alone has no controls, so the box stands plain and its words answer it.
  const wordsAlone = ask?.type === INBOX_ASK.ANSWER && ask.fields === undefined;
  // Note that the controls write the picks alone, never the words, which the box reads and writes where it stands.
  const onDraft = (next: InboxDraft) => inbox.onPicks(item, next);

  const question =
    ask === undefined || wordsAlone ? undefined : (
      <DraftQuestion pane={pane}>
        <AskControls
          ask={ask}
          title={item.title}
          doors={{
            draft: inbox.draftOf(item),
            disabled: false,
            text: {
              self: item.agentId,
              agent,
              skills: agents.readSkills,
              keywords,
              onEnter: () => sendFromPane(pane.current),
            },
            onDraft,
          }}
        />
      </DraftQuestion>
    );

  return (
    <div ref={pane} className="min-w-0">
      <InboxAnswerBox
        item={item}
        readerId={readerId}
        control={inbox}
        agent={agent}
        agents={agents}
        thread={item.thread ?? []}
        controls={question}
        skills={agents.readSkills}
        keywords={keywords}
        replyScope={replyScope}
        onUnarchiveAgent={() => agents.onArchive(item.agentId, false)}
        threadReply={threadReply}
      />
    </div>
  );
}

/** How the chat's own box sends words and files as the reader's message in the thread, as its row draws it while it goes and once sent, handing any the host never heard back to `unheard`. */
export type ThreadSender = (
  text: string,
  attachments: readonly AgentAttachment[],
  unheard: (went: UnheardWords) => void,
) => void;

/** The chat's own box's Also send to chat, which the ask's box in its place ticks too, so the thread holds one tick whichever box stands. */
export interface AlsoSendTick {
  readonly ticked: boolean;
  readonly onTick: (ticked: boolean) => void;
}

/** No item's box ticked. */
const NONE_TICKED: ReadonlySet<string> = new Set();

/**
 * The thread's box while one of its messages' asks waits on the reader: the
 * Inbox's own box, its controls over the field, and the answers on their way
 * or that did not go over it (`AskSends`). Note that words that answer
 * nothing go as the chat's own message in the thread (`inThread`), since a
 * Manager's chat draws no plain reply on its ask's item, and the ask keeps
 * waiting; only an answer goes to the item. Its Also send to chat is the
 * chat's own box's (`alsoSend`), which sends those words.
 */
function AskBox({
  asks,
  item,
  ask,
  agent,
  replyScope,
  inThread,
  alsoSend,
}: {
  asks: ManagerAsks;
  item: InboxItem;
  ask: ReaderAsk;
  agent: AgentSummary;
  replyScope: RefObject<HTMLElement | null>;
  inThread: ThreadSender;
  alsoSend: AlsoSendTick;
}): React.JSX.Element {
  const { inbox: asked, agents, readerId } = asks;
  const writer = useDraftWriter();

  const inbox: TaskInboxControl = useMemo(
    () => ({
      ...asked,
      alsoSends: alsoSend.ticked ? new Set([item.id]) : NONE_TICKED,
      onAlsoSend: (_on, ticked) => alsoSend.onTick(ticked),
      onMessage: (on, draft, also) => {
        const message = inboxThreadSend(on.thread ?? [], draft);

        if (message === undefined || message.answers !== undefined) {
          asked.onMessage(on, draft, also);

          return;
        }

        // Note that the box lets go of the words it sent at once, as the Inbox's does, keeping the picks with the ask, and takes back ahead of what it then holds any the host never heard, since the chat's own box stands hidden while the ask waits.
        const place = asked.placeOf(on);
        writer.update(place, (was) => ({ ...was, text: "", attachments: [] }));
        inThread(message.text, message.attachments, (went) =>
          writer.update(place, (was) => ({
            ...was,
            text: was.text === "" ? went.text : `${went.text}\n${was.text}`,
            attachments: [...went.attachments, ...was.attachments],
          })),
        );
        also?.taken?.();
      },
    }),
    [asked, writer, inThread, alsoSend, item.id],
  );

  return (
    <InboxPictures itemId={item.id} control={inbox.images}>
      <AskSends inbox={inbox} item={item} />
      <ItemReplyBox
        inbox={inbox}
        agents={agents}
        readerId={readerId}
        item={item}
        ask={ask}
        agent={agent}
        keywords={agents.keywords}
        replyScope={replyScope}
        threadReply
      />
    </InboxPictures>
  );
}

/** Which box stands in a Manager's thread: an Inbox item's holding its ask, or none for the chat's own, and where it keeps its draft. */
interface StandingBox {
  readonly itemId: string | undefined;
  readonly place: DraftPlace;
}

/** The chat's own box of the thread `messages` lead with, standing. */
function chatBoxStanding(agent: AgentSummary, messages: readonly string[]): StandingBox {
  return { itemId: undefined, place: agentDraftPlace(agent.taskId, agent.id, messages[0]) };
}

/**
 * Moves the words and files a box holds into the box that stands in its
 * place, after any words already there, and takes them out of the first,
 * so the reader's words go wherever the box does. The picks an ask's
 * controls hold stay with the ask.
 */
function carryWords(writer: DraftWriter, from: DraftPlace, to: DraftPlace): void {
  const moved = writer.heldAt((place) => Equal.equals(place, from));

  if (moved === undefined || (moved.text === "" && moved.attachments.length === 0)) return;

  writer.update(to, (was) => ({
    ...was,
    text: was.text === "" ? moved.text : `${was.text}\n${moved.text}`,
    attachments: [...was.attachments, ...moved.attachments],
  }));
  writer.update(from, (was) => ({ ...was, text: "", attachments: [] }));
}

/**
 * The box at the foot of a Manager's thread: the Inbox's box holding the
 * ask the latest of the thread's `messages` carries while it waits on the
 * reader, root or reply alike, its words that answer nothing sent as the
 * chat's own (`inThread`), else `chatBox`, the chat's own box replying in
 * the thread. Either box ticks the chat's own Also send to chat
 * (`alsoSend`), so the tick stays as the ask comes and goes.
 */
export function ChatThreadBox({
  messages,
  shown: onScreen,
  agent,
  replyScope,
  chatBox,
  inThread,
  alsoSend,
}: {
  /** The thread's messages by id, its root first. */
  messages: readonly string[];
  /** Whether the thread is on screen, which alone reads its ask's item. */
  shown: boolean;
  agent: AgentSummary;
  /** The thread whose words the box stands Reply over, quoting them in. */
  replyScope: RefObject<HTMLElement | null>;
  chatBox: ReactNode;
  /** How `chatBox` sends words as the reader's message in the thread, which the ask's box sends words that answer nothing by. */
  inThread: ThreadSender;
  /** The chat's own box's Also send to chat, which ticks the words `inThread` sends. */
  alsoSend: AlsoSendTick;
}): ReactNode {
  const asks = useContext(ManagerAsksContext);
  const asking = asks === undefined ? undefined : readerAskOf(asks, messages);
  // Note that the thread on screen is the ask's own place, so its latest item is read as an Inbox item opened is, and never while it is hidden.
  const shown = asks === undefined || !onScreen ? undefined : latestItemOf(asks, messages);

  const marks = useInboxReadMarks({
    workspaceId: asks?.workspaceId,
    readerId: asks?.readerId,
  });

  useReadOnOpen({
    shown,
    chosen: shown === undefined ? undefined : inboxRowOf(shown),
    active: false,
    marks,
  });

  // Note that the words in the box carry across as the ask comes and goes, so a box swapped for the other never takes them from the reader.
  const wanted: StandingBox =
    asks === undefined || asking === undefined
      ? chatBoxStanding(agent, messages)
      : { itemId: asking.item.id, place: asks.inbox.placeOf(asking.item) };

  const writer = useDraftWriter();
  const [standing, setStanding] = useState<StandingBox>(() => chatBoxStanding(agent, messages));
  const moves = standing.itemId !== wanted.itemId;
  useLayoutEffect(() => {
    if (!moves) return;
    carryWords(writer, standing.place, wanted.place);
    setStanding(wanted);
  });

  // Note that while the box moves nothing stands, for the frame before the paint, so the box it moves to mounts on the words carried in.
  if (moves) return null;

  if (asks === undefined || asking === undefined) return chatBox;

  return (
    <AskBox
      key={asking.item.id}
      asks={asks}
      item={asking.item}
      ask={asking.ask}
      agent={agent}
      replyScope={replyScope}
      inThread={inThread}
      alsoSend={alsoSend}
    />
  );
}
