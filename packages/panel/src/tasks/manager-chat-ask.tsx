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
 *
 * An open ask is resolved without an answer as the Inbox resolves one, by
 * its Resolve (`inbox-close.tsx`), from the menus of the message it stands
 * on (`useMessageResolve`) and the × over its controls in the thread's box:
 * the item closes at once, with Undo, the Manager hears it was resolved
 * without an answer, and the thread's mark and the Inbox's count let go
 * of it as they read the item closed.
 */

import type { AgentAttachment, AgentSummary } from "@repo/features/agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft, inboxThreadSend } from "@repo/features/inbox-draft";
import { managerThreadReason } from "@repo/features/inbox-feed-model";
import { INBOX_ASK, type InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  type ChatAsk,
  chatAskOf,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import {
  CARD_CORNER,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  type MetaReasonValue,
  STATUS_TONE,
  useMinute,
} from "@repo/ui";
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
import { createPortal } from "react-dom";
import { type DraftPlace, type DraftWriter, useDraftWriter } from "../composer-drafts.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { managerThreadsQuery } from "../live-reads.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { HeldReplies } from "./held-reply.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import {
  AskControls,
  DraftQuestion,
  HeldControls,
  OptionKeysContext,
  QuestionResolve,
  sendFromPane,
  useOptionNumbers,
  WaitingMarker,
} from "./inbox-ask-controls.js";
import { type InboxResolver, resolveAction } from "./inbox-close.js";
import { InboxPictures } from "./inbox-pictures.js";
import { agentDraftPlace, type UnheardWords } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";
import { useInboxReadMarks, useReadOnOpen } from "./use-inbox-read-marks.js";
import type { TaskInboxControl } from "./use-task-inbox.js";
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
  /** The Inbox's Resolve, which settles an open ask without an answer, with Undo (`useInboxResolver`). */
  readonly onResolve: InboxResolver;
}

const ManagerAsksContext = createContext<ManagerAsks | undefined>(undefined);

/** Hands a Manager's chat its asks. */
export const ManagerAsksProvider = ManagerAsksContext.Provider;

/**
 * The Inbox's Resolve of the chat message `messageId`, as its menus offer
 * it (`resolveAction`): the item it carries resolved without an answer,
 * with Undo, while that item stands open; none for a message that carries
 * none open, or outside a Manager's page. Note that each message resolves
 * its own item alone, so a thread holding several open asks keeps the rest.
 */
export function useMessageResolve(messageId: string): MenuAction | undefined {
  const asks = useContext(ManagerAsksContext);
  const item = asks?.byMessage.get(messageId);

  return asks === undefined || item === undefined
    ? undefined
    : resolveAction([item], asks.onResolve);
}

/** The asks of the Manager whose chat is drawn; none outside a Manager's page or card. */
export function useChatAsks(): ManagerAsks | undefined {
  return useContext(ManagerAsksContext);
}

/** How many answers the Inbox gave a thread's asks, and when the latest came; none before any. */
export interface ThreadAnswers {
  readonly count: number;
  readonly lastAt: number | undefined;
}

const NO_ANSWERS: ThreadAnswers = { count: 0, lastAt: undefined };

/**
 * The answers given in the Inbox to the asks the thread's `messages` carry,
 * which the thread lays among its replies as their writers' own
 * (`threadRowsOf`), so its summary counts what its tab draws and says when
 * the latest came; none outside a Manager's page or card.
 */
export function useThreadAnswers(messages: readonly string[]): ThreadAnswers {
  const asks = useContext(ManagerAsksContext);

  if (asks === undefined) return NO_ANSWERS;

  const answers = messages.flatMap((id) =>
    (asks.byMessage.get(id)?.thread ?? []).filter((message) => message.answers !== undefined),
  );

  return {
    count: answers.length,
    lastAt:
      answers.length === 0 ? undefined : Math.max(...answers.map((message) => message.createdAt)),
  };
}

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

  const reason = managerThreadReason(thread, items, asks.readerId, now);

  return reason === undefined
    ? undefined
    : {
        words: reason.words,
        tone: reason.needsReader ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL,
      };
}

/** The ask the chat message `messageId` carries, where it stands for the reader; none for a message that asks nothing. */
function useChatAsk(messageId: string): { asks: ManagerAsks; ask: ChatAsk } | undefined {
  const asks = useContext(ManagerAsksContext);
  const item = asks?.byMessage.get(messageId);
  const ask = item === undefined ? undefined : chatAskOf(item, asks?.readerId);

  return asks === undefined || ask === undefined ? undefined : { asks, ask };
}

/**
 * The ask a Manager's message carries, under its words, while it waits on
 * another member: its controls held still and whom it waits on, as the
 * Inbox's thread draws an ask waiting on someone else (`HeldControls`,
 * `WaitingMarker`). Nothing while it waits on the reader, whose thread's
 * box holds it, nor once answered, since the answer stands in the thread
 * as its writer's own message (`AskAnswerMessage`), nor for a message that
 * asks nothing.
 */
export function ChatMessageAsk({ messageId }: { messageId: string }): React.JSX.Element | null {
  const found = useChatAsk(messageId);

  if (found?.ask.kind !== CHAT_ASK.OTHER) return null;
  const { asks, ask } = found;

  // Note that the ask stands inside the item's pictures, so the media its options carry are read and open as in the Inbox.
  return (
    <InboxPictures itemId={ask.item.id} control={asks.inbox.images}>
      <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
        <HeldControls ask={ask.ask} title={ask.item.title} draft={EMPTY_INBOX_DRAFT} />
        <WaitingMarker on={ask.waitsOn.name} />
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

/** What can take the keyboard among an ask's controls, in the order they stand, a roving set's items included whatever their tab stop. */
const ASK_FOCUSABLE = 'button, input, textarea, [contenteditable="true"], [tabindex]';

/** The controls of the ask drawn in `within` that take the keyboard, in order. */
function askFocusables(within: HTMLElement | null): HTMLElement[] {
  const question = within?.querySelector("[data-inbox-draft-ask]");

  return question === null || question === undefined
    ? []
    : [...question.querySelectorAll<HTMLElement>(ASK_FOCUSABLE)];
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
  onResolve,
  askAt,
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
  /** The Inbox's Resolve, which the ask's × at its top end presses, as the Inbox's own pane offers it (`QuestionResolve`); none where the box offers none. */
  onResolve?: InboxResolver | undefined;
  /** Where the ask's controls stand apart from the box, in the thread's own log, so they scroll with its words and the box alone stays docked: null for the moment before that place is drawn, where they stand nowhere; none where they stand in the box over its field, as while the thread is read or failed. */
  askAt?: HTMLElement | null | undefined;
}): React.JSX.Element {
  const pane = useRef<HTMLDivElement>(null);

  // Note that the options are read where they are drawn, in the log where they stand apart, so the number keys pick them there too.
  const options = useMemo(
    () => ({
      get current(): HTMLElement | null {
        return askAt ?? pane.current;
      },
    }),
    [askAt],
  );

  // Note that an ask of words alone has no controls, so the box stands plain and its words answer it.
  const wordsAlone = ask?.type === INBOX_ASK.ANSWER && ask.fields === undefined;
  // Note that the controls write the picks alone, never the words, which the box reads and writes where it stands.
  const onDraft = (next: InboxDraft) => inbox.onPicks(item, next);
  // The number keys pick the ask's options only where the place the box stands in gives them, a feed card the keyboard stands on or a thread's tab that has it.
  const keys = useContext(OptionKeysContext);

  // The control of the ask last focused, and its place among them.
  const held = useRef<{ element: HTMLElement; at: number } | undefined>(undefined);
  // Where the controls stood as last drawn, and the place of the control that held the keyboard as they moved from there.
  const drawnAt = useRef(askAt);
  const carried = useRef<number | undefined>(undefined);

  // Note that the move is read as it is drawn, before the controls it moves are dropped, so a control the reader left, by Escape or otherwise, is never focused again.
  if (drawnAt.current !== askAt) {
    drawnAt.current = askAt;
    const was = held.current;

    // Note that a move through the moment the log's place is not yet drawn keeps the control it carries until one lands.
    if (
      carried.current === undefined &&
      was !== undefined &&
      was.element === document.activeElement
    ) {
      carried.current = was.at;
    }
  }

  // Note that a control drawn anew as the ask moves into the log, or back, takes the keyboard its twin held as the move began, where nothing took it meanwhile.
  useLayoutEffect(() => {
    const at = carried.current;
    const twin = at === undefined ? undefined : askFocusables(options.current)[at];

    if (twin === undefined) return;
    carried.current = undefined;
    const holder = document.activeElement;

    // Note that the keyboard is taken back only where nothing holds it now, so a move never takes it from elsewhere.
    if (holder !== null && holder !== document.body && holder.isConnected) return;
    twin.focus();
  }, [options]);

  const onFocusCapture = (event: React.FocusEvent) => {
    const { target } = event;

    const at = target instanceof HTMLElement ? askFocusables(options.current).indexOf(target) : -1;

    held.current = target instanceof HTMLElement && at !== -1 ? { element: target, at } : undefined;
  };

  useOptionNumbers({
    box: options,
    ask: keys === undefined ? undefined : ask,
    draft: inbox.draftOf(item),
    onPicks: onDraft,
    hears: () => keys?.() === true,
  });

  const question =
    ask === undefined || wordsAlone ? undefined : (
      <DraftQuestion
        pane={pane}
        close={<QuestionResolve key={item.id} item={item} resolver={onResolve} />}
      >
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
          numbered={keys !== undefined}
        />
      </DraftQuestion>
    );

  // Note that the controls apart stay the box's own child, through a portal, so their keys, picks, and Enter still reach the box as they do over its field.
  const controls =
    question === undefined || askAt === undefined
      ? question
      : askAt === null
        ? null
        : createPortal(
            <Card
              look={CARD_LOOK.RAISED}
              corner={CARD_CORNER.CONTROL}
              padding={CARD_PADDING.NONE}
              shadow={CARD_SHADOW.NONE}
            >
              {question}
            </Card>,
            askAt,
          );

  return (
    <div ref={pane} className="min-w-0" onFocusCapture={onFocusCapture}>
      <InboxAnswerBox
        item={item}
        readerId={readerId}
        control={inbox}
        agent={agent}
        agents={agents}
        thread={item.thread ?? []}
        controls={controls}
        controlsAt={askAt ?? undefined}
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

/**
 * The thread's box while one of its messages' asks waits on the reader: the
 * Inbox's own box, its controls over the field, and the replies the window
 * holds on the ask's item over it, each drawn as the message it becomes
 * (`HeldReplies`): an answer that did not go, since one on its way is drawn
 * answered under its ask. Note that words that answer
 * nothing go as the chat's own message in the thread (`inThread`), since a
 * Manager's chat draws no plain reply on its ask's item, and the ask keeps
 * waiting; only an answer goes to the item.
 */
function AskBox({
  asks,
  item,
  ask,
  agent,
  replyScope,
  inThread,
  askAt,
}: {
  asks: ManagerAsks;
  item: InboxItem;
  ask: ReaderAsk;
  agent: AgentSummary;
  replyScope: RefObject<HTMLElement | null>;
  inThread: ThreadSender;
  askAt: HTMLElement | null | undefined;
}): React.JSX.Element {
  const { inbox: asked, agents, readerId } = asks;
  const writer = useDraftWriter();

  const inbox: TaskInboxControl = useMemo(
    () => ({
      ...asked,
      onMessage: (on, draft, taken) => {
        const message = inboxThreadSend(on.thread ?? [], draft);

        if (message === undefined || message.answers !== undefined) {
          asked.onMessage(on, draft, taken);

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
        taken?.();
      },
    }),
    [asked, writer, inThread],
  );

  return (
    <InboxPictures itemId={item.id} control={inbox.images}>
      <HeldReplies inbox={inbox} item={item} readerId={readerId} />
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
        onResolve={asks.onResolve}
        askAt={askAt}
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
 * the thread.
 */
export function ChatThreadBox({
  messages,
  shown: onScreen,
  agent,
  replyScope,
  chatBox,
  inThread,
  askAt,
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
  /** Where in the thread's log an ask's controls stand apart from the box, as the thread's side pane draws them, null for the moment before that place is drawn; none where they stand in the box (`ItemReplyBox`'s `askAt`). */
  askAt?: HTMLElement | null | undefined;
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
      askAt={askAt}
    />
  );
}
