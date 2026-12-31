import type { AgentAttachment, AgentSummary } from "@repo/features/agent-wire";
import { INBOX_BOX_WORDS, sendPicksWords } from "@repo/features/inbox-ask-words";
import { inboxAskingThread, inboxRowOf, inboxRowThread } from "@repo/features/inbox-digest";
import {
  EMPTY_INBOX_DRAFT,
  type InboxDraft,
  inboxThreadSend,
  shownTicks,
} from "@repo/features/inbox-draft";
import { managerThreadReason } from "@repo/features/inbox-feed-model";
import { readersItem } from "@repo/features/inbox-list-model";
import { INBOX_ASK, INBOX_ASK_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  CHAT_ASK_SURFACE,
  type ChatAsk,
  type ChatThreadReplies,
  chatAskOf,
  chatAsksByMessage,
  chatSetAsideAsk,
  chatThreadAsk,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import type { ManagerChatThreadSummary } from "@repo/features/manager-chat-live";
import {
  chatRowThreadReplies,
  type PendingThreadReply,
} from "@repo/features/manager-chat-thread-summary";
import type { ManagerChatLine } from "@repo/features/manager-chat-view";
import { setupItemAsked } from "@repo/features/setup-card-model";
import { selectHeldChatThread } from "@repo/host/app-state-reads";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type MetaReasonValue,
  STATUS_TONE,
  useMinute,
} from "@repo/ui";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useDraftWriter } from "../composer-drafts.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectManagerChatAsks, useAppStateSlice } from "../use-app-state.js";
import type { AgentUsageRead } from "./agent-context.js";
import { useCatchUpPicks } from "./catch-up-picks.js";
import { ComposerFocusApart, ComposerFocusCarry } from "./composer-field.js";
import { useDeckSent } from "./deck-sent.js";
import { HeldReplies } from "./held-reply.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import {
  AskControls,
  DraftQuestion,
  HeldControls,
  OptionKeysContext,
  sendFromPane,
  useOptionNumbers,
  WaitingMarker,
} from "./inbox-ask-controls.js";
import { type InboxResolver, resolveAction, useInboxResolver } from "./inbox-close.js";
import { InboxPictures } from "./inbox-pictures.js";
import { AskingMessage } from "./open-in-thread.js";
import { threadIn, useReaderThreadsPage } from "./reader-threads.js";
import { SetupAskCard } from "./setup-card.js";
import type { SkillSource } from "./skill-picker.js";
import type { UnheardWords } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";
import { useKeptThread } from "./use-inbox-items.js";
import { useInboxReadMarks, useReadOnOpen } from "./use-inbox-read-marks.js";
import type { TaskInboxControl } from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";

export interface ManagerAsks {
  readonly byMessage: ReadonlyMap<string, InboxItem>;
  readonly inbox: TaskInboxControl;
  readonly agents: AgentsControl;
  readonly readerId: string | undefined;
  readonly workspaceId: string;
  readonly onResolve: InboxResolver;
}

const ManagerAsksContext = createContext<ManagerAsks | undefined>(undefined);

const AsksInThreadContext = createContext(false);

export const AsksInThreadProvider = AsksInThreadContext.Provider;

export const ManagerAsksProvider = ManagerAsksContext.Provider;

export function useMessageResolve(messageId: string): MenuAction | undefined {
  const asks = useContext(ManagerAsksContext);
  const item = asks?.byMessage.get(messageId);

  return asks === undefined || item === undefined
    ? undefined
    : resolveAction([item], asks.onResolve);
}

export function useChatAsks(): ManagerAsks | undefined {
  return useContext(ManagerAsksContext);
}

function askWithRead(
  listed: InboxItem | undefined,
  read: InboxItem,
  sentOn: TaskInboxControl["sentOn"],
): InboxItem | undefined {
  if (listed === undefined || listed.revision < read.revision) return sentOn(read);

  if (listed.thread !== undefined || read.thread === undefined) return undefined;
  const { digest } = inboxRowOf(listed);
  const openIds = new Set(digest.openAsks.map(({ id }) => id));
  const thread = inboxRowThread(digest, read.thread);

  const outdated = thread.some(
    ({ id, ask }) => ask?.status === INBOX_ASK_STATUS.OPEN && !openIds.has(id),
  );

  return outdated ? undefined : { ...listed, thread };
}

function asksWithRead(
  listed: ReadonlyMap<string, InboxItem>,
  read: ReadonlyMap<string, InboxItem> | undefined,
  sentOn: TaskInboxControl["sentOn"],
): ReadonlyMap<string, InboxItem> {
  const taken = [...(read ?? [])].flatMap(([message, item]) => {
    const drawn = askWithRead(listed.get(message), item, sentOn);

    return drawn === undefined ? [] : [[message, drawn] as const];
  });

  return taken.length === 0 ? listed : new Map([...listed, ...taken]);
}

export function useManagerAsks({
  managerId,
  workspaceId,
  inbox,
  agents,
  readerId,
}: {
  managerId: string;
  workspaceId: string | undefined;
  inbox: TaskInboxControl;
  agents: AgentsControl;
  readerId: string | undefined;
}): ManagerAsks | undefined {
  const { open, settled } = inbox.board;
  const onResolve = useInboxResolver();
  const selectAsks = useMemo(() => selectManagerChatAsks(managerId), [managerId]);
  const chatAsks = useAppStateSlice(selectAsks);

  return useMemo(
    () =>
      workspaceId === undefined
        ? undefined
        : {
            byMessage: asksWithRead(
              chatAsksByMessage([...open, ...settled], managerId),
              chatAsks,
              inbox.sentOn,
            ),
            inbox,
            agents,
            readerId,
            workspaceId,
            onResolve,
          },
    [workspaceId, open, settled, managerId, chatAsks, inbox, agents, readerId, onResolve],
  );
}

export function withThreadAsks(
  asks: ManagerAsks | undefined,
  thread: readonly InboxItem[] | undefined,
  managerId: string,
): ManagerAsks | undefined {
  if (asks === undefined || thread === undefined || thread.length === 0) return asks;

  const byMessage = asksWithRead(
    asks.byMessage,
    chatAsksByMessage(thread, managerId),
    asks.inbox.sentOn,
  );

  return byMessage === asks.byMessage ? asks : { ...asks, byMessage };
}

const NO_IDS: readonly string[] = [];

export function useThreadReplies(
  root: string,
  replies: readonly ManagerChatLine[],
  summary?: ManagerChatThreadSummary | undefined,
  sending?: readonly PendingThreadReply[] | undefined,
): ChatThreadReplies {
  const asks = useContext(ManagerAsksContext);
  const messages = replies.map(({ message }) => message);
  const asked = summary?.asked ?? NO_IDS;

  const threadAsks = [...new Set([root, ...messages.map(({ id }) => id), ...asked])].flatMap(
    (id) => {
      const item = asks?.byMessage.get(id);

      return item === undefined ? [] : [chatThreadAsk(item, inboxAskingThread(item))];
    },
  );

  return chatRowThreadReplies(messages, threadAsks, summary, sending);
}

function readerAskOf(
  asks: ManagerAsks,
  messages: readonly string[],
): Extract<ChatAsk, { kind: typeof CHAT_ASK.READER }> | undefined {
  for (const id of messages.toReversed()) {
    const item = asks.byMessage.get(id);
    const ask = item === undefined ? undefined : chatAskOf(item, asks.readerId);

    if (ask?.kind === CHAT_ASK.READER && ask.ask.type !== INBOX_ASK.SETUP) return ask;
  }

  return undefined;
}

function asksReader(asks: ManagerAsks | undefined, messages: readonly string[]): boolean {
  return messages.some((id) => {
    const item = asks?.byMessage.get(id);

    return item !== undefined && chatAskOf(item, asks?.readerId)?.kind === CHAT_ASK.READER;
  });
}

export function useThreadWaits(
  agentId: string,
  root: string,
  messages: readonly string[] = NO_IDS,
): boolean {
  const select = useMemo(() => selectHeldChatThread(agentId, root), [agentId, root]);
  const thread = useAppStateSlice(select)?.rows;

  return asksReader(withThreadAsks(useChatAsks(), thread?.asks, agentId), [
    root,
    ...(thread?.root?.thread?.asked ?? []),
    ...(thread?.messages ?? []).map((message) => message.id),
    ...messages,
  ]);
}

function picksAnswer(asks: ManagerAsks, item: InboxItem): boolean {
  if (asks.inbox.sending.has(item.id)) return false;
  const draft: InboxDraft = { ...asks.inbox.draftOf(item), note: "", attachments: [] };

  return inboxThreadSend(inboxAskingThread(item), draft, false, true)?.answers !== undefined;
}

function latestItemOf(asks: ManagerAsks, messages: readonly string[]): InboxItem | undefined {
  return messages
    .toReversed()
    .map((id) => asks.byMessage.get(id))
    .find((item) => item !== undefined);
}

export function useThreadMark(
  agentId: string,
  messages: readonly string[],
): MetaReasonValue | undefined {
  const asks = useContext(ManagerAsksContext);
  const now = useMinute();
  const root = messages[0];

  const thread = threadIn(useReaderThreadsPage(asks?.readerId), agentId, root);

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

function useChatAsk(messageId: string): { asks: ManagerAsks; ask: ChatAsk } | undefined {
  const asks = useContext(ManagerAsksContext);
  const item = asks?.byMessage.get(messageId);
  const ask = item === undefined ? undefined : chatAskOf(item, asks?.readerId);

  return asks === undefined || ask === undefined ? undefined : { asks, ask };
}

export function useMessageAsks(messageId: string): boolean {
  const found = useChatAsk(messageId);

  return found !== undefined && setupItemAsked(found.ask.item) === undefined;
}

function SettledChatAsk({ messageId }: { messageId: string }): React.JSX.Element | null {
  const asks = useContext(ManagerAsksContext);
  const surface = useContext(AsksInThreadContext) ? CHAT_ASK_SURFACE.THREAD : CHAT_ASK_SURFACE.CHAT;
  const listed = asks?.byMessage.get(messageId);
  const settled = listed !== undefined && chatAskOf(listed, asks?.readerId) === undefined;
  const item = useKeptThread(settled ? listed : undefined);

  const ask =
    item === undefined ? undefined : chatSetAsideAsk(inboxRowOf(item), item.thread, surface);

  if (asks === undefined || item === undefined || ask === undefined) return null;

  return (
    <InboxPictures itemId={item.id} control={asks.inbox.images}>
      <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
        <HeldControls ask={ask} title={item.title} draft={EMPTY_INBOX_DRAFT} faded />
      </div>
    </InboxPictures>
  );
}

export function ChatMessageAsk({ messageId }: { messageId: string }): ReactNode {
  return (
    <AskingMessage value={messageId}>
      <ChatMessageAskOf messageId={messageId} />
    </AskingMessage>
  );
}

function ChatMessageAskOf({ messageId }: { messageId: string }): ReactNode {
  const chat = useContext(ManagerAsksContext);
  const item = chat?.byMessage.get(messageId);
  const found = useChatAsk(messageId);
  const setup = item === undefined ? undefined : setupItemAsked(item);

  if (chat !== undefined && item !== undefined && setup !== undefined) {
    return (
      <SetupAskCard
        item={item}
        found={setup}
        inbox={chat.inbox}
        readerId={chat.readerId}
        workspaceId={chat.workspaceId}
      />
    );
  }

  if (found === undefined) return <SettledChatAsk messageId={messageId} />;
  const { asks, ask } = found;

  if (ask.kind === CHAT_ASK.OTHER) {
    return (
      <InboxPictures itemId={ask.item.id} control={asks.inbox.images}>
        <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
          <HeldControls ask={ask.ask} title={ask.item.title} draft={EMPTY_INBOX_DRAFT} />
          <WaitingMarker on={ask.waitsOn} />
        </div>
      </InboxPictures>
    );
  }

  return <ReaderChatAsk asks={asks} item={ask.item} ask={ask.ask} />;
}

export function useOpenManagerAsk(
  tasks: Pick<TasksControl, "agentView" | "onRevealMessage">,
): (item: Pick<InboxItem, "agentId" | "key">) => boolean {
  const { agents } = useTaskListCollections();

  return (item) => {
    const message = managerAskMessage(item, agents.get(item.agentId)?.kind);

    if (message === undefined) return false;
    tasks.agentView.onOpen(item.agentId);
    tasks.onRevealMessage({
      kind: LINK_DESTINATION.MESSAGE,
      agentId: item.agentId,
      messageId: message,
    });

    return true;
  };
}

type ReaderAsk = Extract<ChatAsk, { kind: typeof CHAT_ASK.READER }>["ask"];

function ReaderChatAsk({
  asks,
  item,
  ask,
}: {
  asks: ManagerAsks;
  item: InboxItem;
  ask: ReaderAsk;
}): React.JSX.Element | null {
  const inThread = useContext(AsksInThreadContext);

  if (inThread || ask.type === INBOX_ASK.SETUP) return null;

  return <InlineAsk asks={asks} item={item} ask={ask} />;
}

export function ItemReplyBox({
  inbox: held,
  agents,
  readerId,
  item,
  ask,
  agent,
  skills,
  keywords,
  replyScope,
  takesFocus,
  read,
}: {
  inbox: TaskInboxControl;
  agents: AgentsControl;
  readerId: string | undefined;
  item: InboxItem;
  ask: ReaderAsk | undefined;
  agent: AgentSummary | undefined;
  skills: SkillSource | undefined;
  keywords: readonly string[];
  replyScope: RefObject<HTMLElement | null>;
  takesFocus?: boolean | undefined;
  read?: AgentUsageRead | undefined;
}): React.JSX.Element {
  const inbox = useCatchUpPicks(held, item, ask);
  const pane = useRef<HTMLDivElement>(null);
  const wordsAlone = ask?.type === INBOX_ASK.ANSWER && ask.fields === undefined;
  const onDraft = (next: InboxDraft) => inbox.onPicks(item, next);
  const keys = useContext(OptionKeysContext);

  useOptionNumbers({
    box: pane,
    ask: keys === undefined ? undefined : ask,
    draft: inbox.draftOf(item),
    onPicks: onDraft,
    hears: () => keys?.() === true,
  });

  const question =
    ask === undefined || wordsAlone ? undefined : (
      <ComposerFocusApart>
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
                skills,
                keywords,
                onEnter: () => sendFromPane(pane.current),
              },
              onDraft,
            }}
            numbered={keys !== undefined}
          />
        </DraftQuestion>
      </ComposerFocusApart>
    );

  return (
    <div ref={pane} className="min-w-0">
      <InboxAnswerBox
        item={item}
        readerId={readerId}
        control={inbox}
        agent={agent}
        agents={agents}
        thread={inboxAskingThread(item)}
        controls={question}
        skills={skills}
        keywords={keywords}
        replyScope={replyScope}
        takesFocus={takesFocus}
        read={read}
        onUnarchiveAgent={() => agents.onArchive(item.agentId, false)}
      />
    </div>
  );
}

function picksOf(ask: ReaderAsk, draft: InboxDraft): number {
  if (ask.type === INBOX_ASK.DECIDE) return draft.choices.length;

  return ask.type === INBOX_ASK.DO ? shownTicks(ask, draft).length : 0;
}

function InlineAsk({
  asks,
  item,
  ask,
}: {
  asks: ManagerAsks;
  item: InboxItem;
  ask: ReaderAsk;
}): React.JSX.Element | null {
  const { inbox, agents, readerId } = asks;
  const { agents: listed } = useTaskListCollections();
  const agent = useTaskListRow(listed, item.agentId);
  const draft = inbox.draftOf(item);
  const sending = inbox.sending.has(item.id);
  const sendable = picksAnswer(asks, item);
  const deckSent = useDeckSent();

  const send = () => {
    if (sendable) inbox.onMessage(item, draft, deckSent?.(item.id));
  };

  const onDraft = (next: InboxDraft) => inbox.onPicks(item, next);

  if (ask.type === INBOX_ASK.ANSWER && ask.fields === undefined) return null;

  return (
    <InboxPictures itemId={item.id} control={inbox.images}>
      <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
        <HeldReplies inbox={inbox} item={item} readerId={readerId} />
        <AskControls
          ask={ask}
          title={item.title}
          doors={{
            draft,
            disabled: sending,
            text: {
              self: item.agentId,
              agent,
              skills: agents.readSkills,
              keywords: agents.keywords,
              onEnter: send,
            },
            onDraft,
          }}
          numbered={false}
        />
        <div>
          <Button
            variant={BUTTON_VARIANT.PRIMARY}
            size={BUTTON_SIZE.COMPACT}
            disabled={!sendable}
            busy={sending}
            busyLabel={INBOX_BOX_WORDS.SENDING}
            onClick={send}
          >
            {sendPicksWords(picksOf(ask, draft), ask)}
          </Button>
        </div>
      </div>
    </InboxPictures>
  );
}

export function useRevealedAskRead(messageId: string | undefined, onScreen: boolean): void {
  const asks = useContext(ManagerAsksContext);

  const shown =
    asks === undefined || messageId === undefined || !onScreen
      ? undefined
      : asks.byMessage.get(messageId);

  const marks = useInboxReadMarks({
    workspaceId: asks?.workspaceId,
    readerId: asks?.readerId,
  });

  useReadOnOpen({ shown, chosen: undefined, active: false, marks });
}

export type ThreadSender = (
  text: string,
  attachments: readonly AgentAttachment[],
  unheard: (went: UnheardWords) => void,
  showLinked?: true,
  settled?: (taken: boolean) => void,
) => void;

function AskBox({
  asks,
  item,
  ask,
  agent,
  replyScope,
  inThread,
  takesFocus,
  read,
}: {
  asks: ManagerAsks;
  item: InboxItem;
  ask: ReaderAsk;
  agent: AgentSummary;
  replyScope: RefObject<HTMLElement | null>;
  inThread: ThreadSender;
  takesFocus?: boolean | undefined;
  read: AgentUsageRead;
}): React.JSX.Element {
  const { inbox: asked, agents, readerId } = asks;
  const writer = useDraftWriter();

  const inbox: TaskInboxControl = useMemo(
    () => ({
      ...asked,
      onMessage: (on, draft, settled, showLinked) => {
        const message = inboxThreadSend(
          inboxAskingThread(on),
          draft,
          readersItem(on, readerId),
          true,
        );

        if (message === undefined || message.answers !== undefined) {
          asked.onMessage(on, draft, settled, showLinked);

          return;
        }

        const place = asked.placeOf(on);
        writer.update(place, (was) => ({ ...was, text: "", attachments: [] }));
        inThread(
          message.text,
          message.attachments,
          (went) =>
            writer.update(place, (was) => ({
              ...was,
              text: was.text === "" ? went.text : `${went.text}\n${was.text}`,
              attachments: [...went.attachments, ...was.attachments],
            })),
          showLinked,
          settled,
        );
      },
    }),
    [asked, writer, inThread, readerId],
  );

  return (
    <InboxPictures itemId={item.id} control={inbox.images}>
      <ItemReplyBox
        inbox={inbox}
        agents={agents}
        readerId={readerId}
        item={item}
        ask={ask}
        agent={agent}
        skills={agents.readSkills}
        keywords={agents.keywords}
        replyScope={replyScope}
        takesFocus={takesFocus}
        read={read}
      />
    </InboxPictures>
  );
}

export function ThreadHeldReplies({ messages }: { messages: readonly string[] }): ReactNode {
  const asks = useContext(ManagerAsksContext);

  return messages.map((id) => {
    const item = asks?.byMessage.get(id);

    return asks === undefined || item === undefined ? null : (
      <InboxPictures key={id} itemId={item.id} control={asks.inbox.images}>
        <HeldReplies inbox={asks.inbox} item={item} readerId={asks.readerId} />
      </InboxPictures>
    );
  });
}

export function ChatThreadBox({
  messages,
  shown: onScreen,
  agent,
  replyScope,
  chatBox,
  inThread,
  askAt,
  takesFocus,
  read,
}: {
  messages: readonly string[];
  shown: boolean;
  agent: AgentSummary;
  replyScope: RefObject<HTMLElement | null>;
  chatBox: ReactNode;
  inThread: ThreadSender;
  askAt?: HTMLElement | null | undefined;
  takesFocus?: boolean | undefined;
  read: AgentUsageRead;
}): ReactNode {
  const asks = useContext(ManagerAsksContext);
  const asking = asks === undefined ? undefined : readerAskOf(asks, messages);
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

  return (
    <ComposerFocusCarry>
      {asks === undefined || asking === undefined ? (
        chatBox
      ) : (
        <MovingBox at={askAt}>
          <AskBox
            key={asking.item.id}
            asks={asks}
            item={asking.item}
            ask={asking.ask}
            agent={agent}
            replyScope={replyScope}
            inThread={inThread}
            takesFocus={takesFocus}
            read={read}
          />
        </MovingBox>
      )}
    </ComposerFocusCarry>
  );
}

function MovingBox({
  at,
  children,
}: {
  at: HTMLElement | null | undefined;
  children: ReactNode;
}): ReactNode {
  const [box] = useState(() => {
    const made = document.createElement("div");
    made.className = "min-w-0";

    return made;
  });

  const foot = useRef<HTMLDivElement>(null);
  const drawnAt = useRef(at);
  const carried = useRef<HTMLElement | undefined>(undefined);

  if (drawnAt.current !== at) {
    drawnAt.current = at;
    const held = document.activeElement;

    if (carried.current === undefined && held instanceof HTMLElement && box.contains(held)) {
      carried.current = held;
    }
  }

  useLayoutEffect(() => {
    const place = at ?? foot.current;

    if (place === null) return;

    if (box.parentElement !== place) place.append(box);

    const was = carried.current;

    if (was === undefined) return;
    carried.current = undefined;
    const holder = document.activeElement;

    if (holder !== null && holder !== document.body && holder.isConnected) return;

    if (was.isConnected) was.focus();
  }, [at, box]);

  useEffect(() => () => box.remove(), [box]);

  return (
    <>
      {createPortal(children, box)}
      {at === undefined ? <div ref={foot} className="contents" /> : null}
    </>
  );
}
