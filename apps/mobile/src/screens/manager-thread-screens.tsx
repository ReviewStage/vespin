import {
  keptRefusedAgent,
  messageRefusalWords,
  type RefusedAgent,
} from "@repo/features/agent-refusal-words";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_KIND, PRODUCT_SURFACE } from "@repo/features/analytics";
import { iosChatThreadRoute } from "@repo/features/ios-app-links";
import { OPENED_ITEM } from "@repo/features/ios-chat-ask-route";
import { askSeededChat } from "@repo/features/manager-chat-ask";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import {
  anchoredThreadRead,
  HELD_GAP,
  heldThreadRead,
  missesHeldReplies,
  rootOfThreadRead,
  THREAD_ASK_SEAT,
  THREAD_LANDING,
  threadAskSeat,
  threadGapsOf,
  threadLandingOf,
  threadMessagesOf,
  withHeldReplies,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import { CHAT_THREAD_WORDS, managerChatView } from "@repo/features/manager-chat-view";
import { messageReactionsOf } from "@repo/features/message-reactions";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { isAgentGone } from "@repo/features/shown-agent-read";
import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { AppManagerChat } from "@repo/host/app-state";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  AgentTranscript,
  ARCHIVED_SEND_LABEL,
  agentTitleMark,
  archivedChip,
  BAR_TITLE,
  BUTTON_LOOK,
  ChipPullRequestsProvider,
  Composer,
  ComposerInCard,
  composerHead,
  DockChips,
  GAP_STANDING,
  type GapReads,
  GLYPH,
  GlassDock,
  keptMembers,
  managerThreadItems,
  NO_TOGGLES,
  openCuts,
  ownLinesSince,
  PictureOriginProvider,
  StackSubtitle,
  shownFiles,
  TRANSCRIPT_LOOK,
  TRY_AGAIN_WORDS,
  type TranscriptItem,
  type TranscriptToggles,
  toggledAt,
  type UndeliveredLine,
  UndeliveredReply,
  useColors,
  useKept,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  withWaitingLine,
} from "@repo/ui-native";

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { keptTranscript } from "../agents/kept-transcript.js";
import { useMessageLink } from "../agents/message-link.js";
import { useClaimThreadBox } from "../agents/thread-box-claims.js";
import {
  useAgentTranscript,
  useCardManagerChat,
  useHeldTranscript,
  useManagerChat,
  useManagerChatThread,
  useManagerChatThreadRetry,
  useManagerChatThreadUnanswered,
  useSentFiles,
  useShownAgent,
  useThreadGaps,
  useThreadPaged,
  useThreadRoot,
  useUnarchive,
  useWholeParts,
} from "../agents/use-agent.js";
import { useAgentAddress } from "../agents/use-agent-address.js";
import { type AgentApprovals, useAgentApprovals } from "../agents/use-agent-approvals.js";
import {
  type AgentComposer,
  type UndeliveredActs,
  useAgentComposer,
} from "../agents/use-agent-composer.js";
import { useChatAskDrawing } from "../agents/use-chat-ask-drawing.js";
import { useChatEditHistory } from "../agents/use-chat-edit-history.js";
import { useChatReact } from "../agents/use-chat-react.js";
import { useChatReminders } from "../agents/use-chat-reminders.js";
import {
  useChatMessageResolve,
  useChatThreadAsk,
  useManagerAskRows,
} from "../agents/use-chat-thread-ask.js";
import { useChatThreadReasons } from "../agents/use-chat-thread-reasons.js";
import { useManagerNames } from "../agents/use-manager-names.js";
import { useChatFaces, useManagerThreadLooks, useThreadNewLine } from "../agents/use-managers.js";
import { useMessageActs } from "../agents/use-message-acts.js";
import { useMessagesMade, useWorkspaceStepOf } from "../agents/use-messages-made.js";
import { usePlaceAddress } from "../agents/use-place-address.js";
import { useChatRawText } from "../agents/use-raw-text.js";
import { useTranscriptMedia } from "../agents/use-transcript-media.js";
import { useUsageHold } from "../agents/use-usage-hold.js";
import { attachMenu } from "../attach-menu.js";
import { useAppState } from "../host/use-app-state.js";
import { drawSetupResult } from "../inbox/setup-cards.js";
import { useInboxThread } from "../inbox/use-inbox.js";
import { useItemMarks } from "../inbox/use-item-marks.js";
import { useInboxItemSeen } from "../inbox/use-item-seen.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { clientKeyOf, useWaitingSend } from "../inbox/use-waiting-sends.js";
import { useNewestNote } from "../newest-note.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { useAgentSendDrawnCount } from "../reply-drawn.js";
import { FocusedPlaceholderScope, usePushTargetReady, useScreenOpenSpan } from "../screen-open.js";
import { LANDING_PARAM } from "../stack-router.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useOnOwnTab } from "../tab-route.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
import { useBarRoom } from "../use-bar-room.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider } from "../use-pictures.js";
import { afterSent, answerEditHead, threadAskHead } from "./inbox-ask.js";
import { InboxItemBox } from "./inbox-item-box.js";

const NO_CHAT: AppManagerChat = { messages: [] };

const NO_ROWS: readonly TranscriptItem[] = [];

const NO_CALLS: ReadonlySet<string> = new Set();

const TEST_IDS = { FIELD: "thread-composer-field", ATTACH: "thread-composer-attach" } as const;

const CARD_TEST_IDS = {
  field: "feed-card-composer-field",
  add: "feed-card-composer-attach",
} as const;

function ChatThreadComposer({
  composer,
  note,
  inCard = false,
  replies,
  onUnarchive,
  onSent,
}: {
  readonly composer: ReturnType<typeof useAgentComposer>;
  readonly onUnarchive?: (() => Promise<boolean>) | undefined;
  readonly onSent?: (() => void) | undefined;
  readonly note: string | undefined;
  readonly replies?: ReactNode | undefined;
  readonly inCard?: boolean | undefined;
}) {
  const dictated = useDictation(composer.words, composer.onWords);
  const said = useNewestNote([composer.note, dictated.note, note]);

  const head = composerHead({
    lead: replies,
    controls: answerEditHead(composer.answering),
    onCancelEdit: composer.cancelMessageEdit,
    note: said,
  });

  const props = {
    placeholder: composer.placeholder,
    placeholderInReplay: true,
    words: composer.words,
    onWords: composer.onWords,
    sendable: composer.sendable,
    sendHeld: composer.sendHeld,
    onSend: afterSent(
      onUnarchive === undefined
        ? composer.send
        : (words: string) => onUnarchive().then((took) => took && composer.send(words)),
      onSent,
    ),
    sendLabel: onUnarchive === undefined ? undefined : ARCHIVED_SEND_LABEL,
    addMenu: attachMenu(composer.attach),
    dictation: dictated.dictation,
    onDropPictures: composer.dropPictures,
    onLongPaste: composer.pasteText,
    head,
    above:
      onUnarchive === undefined ? undefined : <DockChips chips={[archivedChip(onUnarchive)]} />,
    focusAsk: composer.focusAsk,
    pills: composer.pills,
  };

  if (inCard) return <ComposerInCard {...props} testIds={CARD_TEST_IDS} />;

  return <Composer {...props} testIds={{ field: TEST_IDS.FIELD, add: TEST_IDS.ATTACH }} />;
}

export function ChatThreadBox({
  agentId,
  root,
  onSent,
}: {
  readonly agentId: string;
  readonly root: string;
  readonly onSent?: (() => void) | undefined;
}) {
  const agent = useAgentRow(agentId);
  const readerId = useAppState(selectInboxReader);
  const onUnarchive = useUnarchive(agentId, useShownAgent(agentId));
  const transcript = useHeldTranscript(agentId)?.rows;
  const status = agent?.status ?? transcript?.word?.status;
  const composer = useAgentComposer(agentId, agent, transcript, status, undefined, root);
  const sending = useCardManagerChat(agentId)?.rows?.sending;

  const refused = (sending ?? []).flatMap((sent) =>
    sent.threadRoot !== root || sent.refused === undefined
      ? []
      : [
          <UndeliveredReply
            key={sent.clientKey}
            words={sent.text}
            line={{
              why: messageRefusalWords(sent.refused, agent, readerId),
              newThread: false,
              onRetry: () => composer.undelivered.retry(sent.clientKey),
              onEdit: () => composer.undelivered.edit(sent.clientKey),
              onDelete: () => composer.undelivered.drop(sent.clientKey),
            }}
          />,
        ],
  );

  return (
    <ChatThreadComposer
      composer={composer}
      note={undefined}
      inCard
      replies={refused.length === 0 ? undefined : refused}
      onUnarchive={onUnarchive}
      onSent={onSent}
    />
  );
}

function ManagerThreadComposerArea({
  id,
  agent,
  transcript,
  status,
  root,
  named,
  editMessage,
  undeliveredActs,
  ask,
  askInThread,
  messageSent,
  onUnarchive,
}: {
  readonly id: string;
  readonly agent: Parameters<typeof useAgentComposer>[1];
  readonly transcript: Parameters<typeof useAgentComposer>[2];
  readonly status: Parameters<typeof useAgentComposer>[3];
  readonly root: string;
  readonly named: string;
  readonly editMessage: RefObject<AgentComposer["editMessage"] | undefined>;
  readonly undeliveredActs: RefObject<UndeliveredActs | undefined>;
  readonly ask: ReturnType<typeof useChatThreadAsk>["ask"];
  readonly askInThread: boolean;
  readonly messageSent: AgentApprovals["messageSent"];
  readonly onUnarchive: (() => Promise<boolean>) | undefined;
}) {
  const composer = useAgentComposer(id, agent, transcript, status, messageSent, root, named);

  useEffect(() => {
    editMessage.current = composer.editMessage;
    undeliveredActs.current = composer.undelivered;

    return () => {
      editMessage.current = undefined;
      undeliveredActs.current = undefined;
    };
  }, [editMessage, composer.editMessage, undeliveredActs, composer.undelivered]);

  if (ask === undefined || composer.answering !== undefined) {
    return <ChatThreadComposer composer={composer} note={undefined} onUnarchive={onUnarchive} />;
  }

  return <InboxItemBox listed={ask.listed} readerId={ask.readerId} askInThread={askInThread} />;
}

const THREAD_OPEN = {
  family: SURFACE_FAMILY.MESSAGES,
  kind: SURFACE_KIND.THREAD,
  sync: SYNC_FAMILY.MESSAGES.switch,
} as const;

export const THREAD_SURFACES = [SURFACE_KIND.THREAD] as const;

export function ManagerThread({
  id,
  root: named,
  message,
  ask: askNamed,
  landing: landingNamed,
  chatBeside,
  subtitled = false,
}: {
  readonly id: string;
  readonly root: string;
  readonly message?: string | undefined;
  readonly ask?: string | undefined;
  readonly landing?: string | undefined;
  readonly chatBeside: boolean;
  readonly subtitled?: boolean | undefined;
}) {
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const barRoom = useBarRoom();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const agent = useAgentRow(id);
  const shown = useShownAgent(id);
  const onUnarchive = useUnarchive(id, shown);
  const readerId = useAppState(selectInboxReader);
  const kept = heldValue(useManagerChat(id, true));
  const managerNames = useManagerNames();
  const chatFaces = useChatFaces(shown, readerId);

  const managerName =
    chatFaces?.managerName ?? (shown === undefined ? "" : managerNames.nameOf(shown));

  const askMessage = askNamed ?? message;
  const askId = askMessage ?? named;
  const askRow = useManagerAskRows(id).get(askId);
  const threadRoot = useThreadRoot(id, named);
  const threadHeld = useManagerChatThread(id, threadRoot);
  const threadLive = threadHeld.standing === HELD_STANDING.LIVE;
  const threadFailed = threadHeld.standing === HELD_STANDING.NEVER_FAILED;

  const threadGone =
    threadHeld.standing === HELD_STANDING.NEVER_FAILED && isAgentGone(threadHeld.cause);

  const threadUnanswered = useManagerChatThreadUnanswered(id, threadRoot);
  const retryThread = useManagerChatThreadRetry(id, threadRoot);

  const threads = useManagerThreads(false).page?.threads;

  const heldThread = useMemo(
    () =>
      threadLive || threadGone ? undefined : heldThreadRead(id, named, kept?.messages, threads),
    [threadLive, threadGone, id, named, kept?.messages, threads],
  );

  const { read: landedRead, ask: askOlder } = useThreadPaged(id, threadRoot, heldValue(threadHeld));
  const threadGaps = useThreadGaps(id, askOlder);

  const threadRead = useMemo(
    () => (landedRead === undefined ? undefined : withHeldReplies(landedRead, heldThread)),
    [landedRead, heldThread],
  );

  const [anchor, setAnchor] = useState<string | undefined>(undefined);
  const [released, setReleased] = useState(false);

  const anchoredRead = useMemo(
    () =>
      threadRead === undefined || anchor === undefined || released
        ? undefined
        : anchoredThreadRead(threadRead, anchor),
    [threadRead, anchor, released],
  );

  if (threadRead !== undefined && anchor !== undefined && !released && anchoredRead === undefined)
    setReleased(true);

  const askHeld =
    threadRead === undefined && heldThread?.messages.some((each) => each.id === askId) === true;

  if (askHeld && anchor === undefined) setAnchor(heldThread.messages.at(-1)?.id);

  const drawnRead = anchoredRead ?? threadRead ?? heldThread;

  const read = useMemo(
    () =>
      drawnRead === undefined
        ? kept
        : {
            ...(kept ?? NO_CHAT),
            messages: withThreadReplies(kept?.messages, threadMessagesOf(drawnRead)),
          },
    [drawnRead, kept],
  );

  const seeded = useMemo(
    () =>
      drawnRead !== undefined || threadFailed || askRow === undefined || askId !== named
        ? undefined
        : askSeededChat(read ?? NO_CHAT, {
            id: askId,
            digest: askRow.digest,
            authorName: managerName,
          }),
    [drawnRead, threadFailed, askRow, askId, named, read, managerName],
  );

  const chatPage = seeded === undefined || seeded === NO_CHAT ? read : seeded;

  const root =
    chatPage?.messages.find((each) => each.id === named)?.threadRoot ??
    rootOfThreadRead(threadRead) ??
    chatPage?.messages.find((each) => each.thread?.asked.includes(named) === true)?.id ??
    named;

  const rootMessage = chatPage?.messages.find(
    (each) => each.id === root && each.threadRoot === null,
  );

  useClaimThreadBox(id, root);
  useAgentSendDrawnCount(id, root, chatPage);
  const held = useAgentTranscript(id);
  const transcript = held?.rows;
  const messages = transcript?.messages;
  const status = agent?.status ?? transcript?.word?.status ?? shown?.status;
  const writing = status !== undefined && agentAtWork(status);
  const running = writing ? (agent?.turnId ?? undefined) : undefined;
  const drawsWorking = writing && !chatBeside;
  const usageHold = useUsageHold(shown, transcript);
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const whole = useWholeParts(id);
  const openLink = useOpenLink(shown?.workspaceId);
  const chatMade = useMessagesMade(id);
  const workspaceStepOf = useWorkspaceStepOf();

  const messageMade = useCallback(
    (messageId: string) => chatMade.own.get(messageId),
    [chatMade.own],
  );

  const placeAddress = usePlaceAddress(shown?.workspaceId);
  const reacting = useChatReact(id);
  const editMessage = useRef<AgentComposer["editMessage"] | undefined>(undefined);
  const undeliveredActs = useRef<UndeliveredActs | undefined>(undefined);

  const composer = useMemo(
    () => ({
      editMessage: (line: Parameters<AgentComposer["editMessage"]>[0]) =>
        editMessage.current?.(line),
    }),
    [],
  );

  const [workAt] = useState(() => new Map<string, string>());
  const missesReplies = missesHeldReplies(threadRead ?? heldThread);

  const chatView = useMemo(
    () =>
      chatPage === undefined
        ? undefined
        : managerChatView(reacting.drawn(chatPage.messages), messages ?? [], {
            running,
            sending: chatPage.sending ?? [],
            workAt: drawnRead === undefined || missesReplies ? undefined : workAt,
          }),
    [chatPage, reacting, messages, running, drawnRead, missesReplies, workAt],
  );

  const threadReasons = useChatThreadReasons(id, chatView);

  const rootLine = chatView?.top.find(
    (line) => line.message.id === root && line.message.threadRoot === null,
  );

  const chatHoldsThread =
    (chatView?.threads.get(root)?.length ?? 0) > 0 || rootLine?.message.thread?.count === 0;

  const ready =
    threadRead !== undefined || (threadFailed && rootLine !== undefined && chatHoldsThread);

  const rootSeq = rootLine?.message.seq;
  const [heads] = useState(() => new Set<string>());

  const gaps = useMemo(() => threadGapsOf(drawnRead, rootSeq), [drawnRead, rootSeq]);

  const gapReads = useMemo((): GapReads => {
    const anchored = anchoredRead !== undefined;

    return {
      standing: (before) =>
        before !== HELD_GAP
          ? threadGaps.standing(before)
          : anchored
            ? GAP_STANDING.WAITING
            : threadUnanswered
              ? GAP_STANDING.FAILED
              : GAP_STANDING.READING,
      onRead: (before) => {
        if (before !== HELD_GAP) threadGaps.onRead(before);
        else if (anchored) setReleased(true);
      },
      onRetry: (before) => {
        if (before === HELD_GAP) retryThread();
        else threadGaps.onRetry(before);
      },
    };
  }, [anchoredRead, threadUnanswered, threadGaps, retryThread]);

  const threadIds = useMemo(
    () =>
      new Set(
        (chatPage?.messages ?? [])
          .filter((each) => each.id === root || each.threadRoot === root)
          .map((each) => each.id),
      ),
    [chatPage?.messages, root],
  );

  const newestAt = useMemo(() => {
    if (!ready) return undefined;

    const held = (chatPage?.messages ?? []).filter(
      (each) => each.id === root || each.threadRoot === root,
    );

    if (!held.some((each) => each.id === root && each.threadRoot === null)) return undefined;

    return Math.max(...held.map((each) => each.createdAt));
  }, [ready, chatPage?.messages, root]);

  const { id: newLine, markedFrom } = useThreadNewLine(
    id,
    root,
    ready ? chatView : undefined,
    readerId,
  );

  const markThreadUnread = useManagerThreadLooks(
    newestAt === undefined || shown?.kind !== AGENT_KIND.MANAGER ? undefined : id,
    root,
    newestAt,
  );

  const markUnread = useMemo(
    () =>
      markThreadUnread === undefined
        ? undefined
        : (messageId: string, sentAt: number) =>
            markThreadUnread(messageId, sentAt, markedFrom(sentAt)),
    [markThreadUnread, markedFrom],
  );

  const askLinks = useMemo(() => ({ repository: null, openLink }), [openLink]);

  const askDrawing = useChatAskDrawing({
    agentId: id,
    thread: threadIds,
    threadAsks: threadRead?.asks,
    readerId,
    managerName,
    links: askLinks,
    shown,
  });

  const askIds = useMemo(() => askDrawing.asks.map(({ item }) => item.id), [askDrawing.asks]);
  const itemMarks = useItemMarks(askIds, id);

  const inboxReactions = useCallback(
    (messageId: string) => itemMarks.marksOf(messageId)?.reactions,
    [itemMarks],
  );

  const given = transcript?.word?.reactions;
  const messageReactions = useMemo(() => messageReactionsOf(given), [given]);

  const items = useMemo(
    () =>
      !(ready || heldThread !== undefined || seeded !== undefined) ||
      chatPage === undefined ||
      chatView === undefined
        ? undefined
        : managerThreadItems(chatView, root, messages ?? [], {
            writing: drawsWorking,
            usageHold,
            readerId,
            toggles,
            now: Date.now(),
            pullRequests: [],
            wholePart: whole.read,
            sending: chatPage.sending,
            managerName: chatFaces?.managerName,
            managerAgentId: id,
            agentId: id,
            messageReactions,
            readerName: chatFaces?.readerName,
            placeAddress,
            threadReasons,
            asks: askDrawing.asks,
            inboxReactions,
            newLine,
            chatGaps: gaps,
            heads,
          }),
    [
      ready,
      heldThread,
      seeded,
      chatPage,
      chatView,
      messages,
      root,
      drawsWorking,
      usageHold,
      readerId,
      toggles,
      whole.read,
      chatFaces,
      placeAddress,
      id,
      messageReactions,
      threadReasons,
      askDrawing.asks,
      inboxReactions,
      newLine,
      gaps,
      heads,
    ],
  );

  const approvals = useAgentApprovals(agent, id, NO_CALLS);
  const waitingWords = approvals.waiting?.words;

  const waitingItems = useMemo(
    () => withWaitingLine(items ?? NO_ROWS, waitingWords),
    [items, waitingWords],
  );

  const rows = useKept(waitingItems, keptTranscript);

  const threadOpenDrawn = useScreenOpenSpan({
    of: named,
    held: { heldSome: drawnRead !== undefined, heldNewest: threadLive },
    timed: THREAD_OPEN,
    draw: {
      newest: threadLive,
      rows: drawnRead === undefined ? 0 : (threadMessagesOf(drawnRead)?.length ?? 0),
    },
  });

  usePushTargetReady(iosChatThreadRoute(id, named), drawnRead !== undefined);

  const chipPullRequests = useChipPullRequests(shown?.taskId ?? undefined);

  const [reveal, setReveal] = useState<
    | { readonly messageId: string; readonly landing: string | undefined; readonly serial: number }
    | undefined
  >(undefined);

  const revealed =
    reveal !== undefined && reveal.messageId === message && reveal.landing === landingNamed;

  if (message !== undefined && reveal !== undefined && !revealed && !released) setReleased(true);

  const landing =
    message === undefined || revealed
      ? undefined
      : threadLandingOf(
          rows.some((item) => item.place.row === message),
          threadLive ? threadRead : undefined,
        );

  if (message !== undefined && landing?.kind === THREAD_LANDING.REVEAL)
    setReveal({ messageId: message, landing: landingNamed, serial: (reveal?.serial ?? 0) + 1 });

  const seekAt = landing?.kind === THREAD_LANDING.SEEK ? landing.before : undefined;

  const readGap = gapReads.onRead;
  useEffect(() => {
    if (seekAt !== undefined) readGap(seekAt);
  }, [seekAt, readGap]);
  const cuts = useMemo(() => openCuts(rows), [rows]);
  useEffect(() => whole.ask(cuts), [whole, cuts]);
  const address = useAgentAddress(id, shown?.workspaceId, shown?.taskId ?? undefined);
  const transcriptMedia = useTranscriptMedia({ agentId: id, address, items: rows, near: rows });
  const sentFiles = useSentFiles(useMemo(() => shownFiles(rows), [rows]));

  const chatMessages = useKept(
    useMemo(
      (): ReadonlySet<string> => new Set((chatPage?.messages ?? []).map((message) => message.id)),
      [chatPage?.messages],
    ),
    keptMembers,
  );

  const resolveOf = useChatMessageResolve(id);

  const onReact = useCallback(
    (press: ManagerChatReactionPress) =>
      chatMessages.has(press.messageId) ? reacting.react(press) : itemMarks.react(press),
    [chatMessages, reacting, itemMarks],
  );

  const rawText = useChatRawText({
    agentId: id,
    messages: chatPage?.messages,
    asks: askDrawing.asks,
  });

  const messageActs = useMessageActs({
    agentId: id,
    agent: shown,
    transcript,
    readerId,
    composer,
    calling: false,
    chatMessages,
    markUnread,
    resolveOf,
    rawOf: rawText.rawOf,
  });

  const reminders = useChatReminders({ agentId: id, chatMessages });
  const editHistory = useChatEditHistory(id);

  const sending = chatPage?.sending;
  const [openedAt] = useState(Date.now);

  const inFlight = useMemo(() => new Set((sending ?? []).map((line) => line.clientKey)), [sending]);

  const ownSending = useMemo(
    () => new Set([...inFlight, ...ownLinesSince(rows, openedAt)]),
    [inFlight, rows, openedAt],
  );

  const messageLink = useMessageLink(id, shown?.workspaceId, inFlight);
  const refusedAgent = useKept<RefusedAgent | undefined>(agent, keptRefusedAgent);

  const undelivered = useCallback(
    (lineId: string): UndeliveredLine | undefined => {
      const sent = sending?.find((each) => each.clientKey === lineId);

      return sent?.refused === undefined
        ? undefined
        : {
            why: messageRefusalWords(sent.refused, refusedAgent, readerId),
            newThread: false,
            onRetry: () => undeliveredActs.current?.retry(lineId),
            onEdit: () => undeliveredActs.current?.edit(lineId),
            onDelete: () => undeliveredActs.current?.drop(lineId),
          };
    },
    [sending, refusedAgent, readerId],
  );

  const waiting = useWaitingSend(sending, clientKeyOf);

  const { threadMessages, drawnMessages } = useMemo(() => {
    const held = (chatPage?.messages ?? [])
      .filter((each) => each.id === root || each.threadRoot === root)
      .toSorted((a, b) => b.seq - a.seq)
      .map((each) => each.id);

    const asked = [
      ...(chatPage?.messages.find((each) => each.id === root)?.thread?.asked ?? []),
      ...(threadRead?.root?.thread?.asked ?? []),
      ...(threadRead?.asks ?? []).map((item) => item.key),
    ].filter((each) => !held.includes(each));

    const ids = [...held, ...new Set(asked)];

    return {
      threadMessages:
        askMessage !== undefined && ids.includes(askMessage)
          ? [askMessage, ...ids.filter((each) => each !== askMessage)]
          : ids,
      drawnMessages: held,
    };
  }, [chatPage?.messages, root, askMessage, threadRead?.asks, threadRead?.root]);

  const { ask } = useChatThreadAsk(id, threadMessages);
  const askHead = ask === undefined ? undefined : threadAskHead(ask.listed.item);

  const seat =
    ask === undefined
      ? undefined
      : threadAskSeat({
          askedAt: ask.listed.item.postedAt,
          drawn: chatFaces !== undefined && drawnMessages.includes(ask.messageId),
          read: threadRead,
          failed: threadFailed,
          seeking:
            chatFaces === undefined ||
            (message === ask.messageId &&
              (seekAt === undefined
                ? !threadLive && !threadUnanswered
                : threadGaps.standing(seekAt) !== GAP_STANDING.FAILED)),
        });

  const transcriptAsking =
    ask === undefined || askHead === undefined || seat !== THREAD_ASK_SEAT.THREAD
      ? undefined
      : { messageId: ask.messageId, head: askHead };

  const composedAskId = transcriptAsking?.messageId;
  const drawnChatAsk = askDrawing.chatAsk;

  const chatAsk = useCallback(
    (messageId: string) => drawnChatAsk(messageId, messageId === composedAskId),
    [drawnChatAsk, composedAskId],
  );

  const drawnAskOptions = askDrawing.chatAskOptions;

  const chatAskOptions = useCallback(
    (messageId: string) => drawnAskOptions(messageId, messageId === composedAskId),
    [drawnAskOptions, composedAskId],
  );

  const managerFace = chatFaces?.faces.manager;

  const pictureOrigin = useMemo(
    () => ({ mark: agentTitleMark({ face: managerFace, working: false }) }),
    [managerFace],
  );

  const failed = threadFailed && !ready;
  const gone = threadLive && rootLine === undefined;

  const empty = gone
    ? { title: CHAT_THREAD_WORDS.GONE, symbol: GLYPH.THREAD }
    : {
        title: failed ? CHAT_THREAD_WORDS.FAILED : CHAT_THREAD_WORDS.READING,
        symbol: failed ? GLYPH.FAILED : GLYPH.THREAD,
        loading: !failed,
        readFailed: failed,
        action: failed
          ? {
              label: TRY_AGAIN_WORDS,
              look: BUTTON_LOOK.BORDERED,
              onPress: retryThread,
            }
          : undefined,
      };

  return (
    <LinkWorkspace id={shown?.workspaceId}>
      <GlassDock
        bar={
          <ManagerThreadComposerArea
            id={id}
            agent={agent}
            transcript={transcript}
            status={status}
            root={root}
            named={named}
            editMessage={editMessage}
            undeliveredActs={undeliveredActs}
            ask={ask}
            askInThread={seat !== THREAD_ASK_SEAT.COMPOSER}
            messageSent={approvals.messageSent}
            onUnarchive={onUnarchive}
          />
        }
      >
        <PicturesProvider
          owner={PICTURE_OWNER.AGENT}
          ownerId={id}
          kind={PRODUCT_PICTURE_KIND.AGENT}
        >
          <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>
            <PictureOriginProvider origin={pictureOrigin}>
              <AgentTranscript
                items={rows}
                bar={barRoom}
                onDrawn={threadOpenDrawn}
                head={null}
                empty={empty}
                reveal={reveal}
                gaps={gapReads}
                sending={ownSending}
                heldCall={approvals.heldCall}
                repository={null}
                onOpenLink={openLink}
                onToggle={(item) => setToggles((was) => toggledAt(was, item))}
                onOpenPage={(item) =>
                  router.push({
                    pathname: onOwnTab("/agents/[id]/page"),
                    params: {
                      id,
                      page: item.page,
                      version: String(item.version),
                      title: item.title,
                    },
                  })
                }
                mediaSource={transcriptMedia.mediaSource}
                fileSource={sentFiles.source}
                onRetryFile={sentFiles.retry}
                onRetryMedia={transcriptMedia.onRetryMedia}
                onOpenElsewhere={transcriptMedia.onOpenElsewhere}
                onOpenAddress={openInSafari}
                agentId={id}
                messageLink={messageLink}
                messageMore={messageActs.more}
                messageGroups={reminders.groups}
                messageReminded={reminders.reminded}
                messageMade={messageMade}
                workspaceStepOf={workspaceStepOf}
                look={TRANSCRIPT_LOOK.CHANNEL}
                channel={chatFaces?.faces}
                onReact={onReact}
                onOpenEditHistory={editHistory.open}
                undelivered={undelivered}
                waiting={waiting}
                inboxReply={askDrawing.inboxReply}
                chatAsk={chatAsk}
                chatAskMedia={askDrawing.chatAskMedia}
                setupResult={drawSetupResult}
                asking={transcriptAsking}
                chatAskWaiting={askDrawing.chatAskWaiting}
                chatAskOptions={chatAskOptions}
              />
            </PictureOriginProvider>
          </ChipPullRequestsProvider>
        </PicturesProvider>
        {reminders.sheet}
        {editHistory.sheet}
        {rawText.sheet}
        {subtitled ? (
          <StackSubtitle
            words={rootMessage?.slackMirrored === true ? CHAT_THREAD_WORDS.SLACK : ""}
            leading={regular}
          />
        ) : null}
      </GlassDock>
    </LinkWorkspace>
  );
}

export function ManagerThreadScreen() {
  const {
    id = "",
    root = "",
    message,
    ask,
    [LANDING_PARAM]: landing,
    [OPENED_ITEM.PARAM]: opened,
  } = useLocalSearchParams<{
    id: string;
    root: string;
    message?: string;
    ask?: string;
    [LANDING_PARAM]?: string;
    [OPENED_ITEM.PARAM]?: string;
  }>();

  const colors = useColors();

  return (
    <>
      <Stack.Screen
        options={{
          title: CHAT_THREAD_WORDS.TITLE,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <FocusedPlaceholderScope surfaces={THREAD_SURFACES}>
        <ManagerThread
          id={id}
          root={root}
          message={message}
          ask={ask}
          landing={landing}
          chatBeside={false}
          subtitled
        />
      </FocusedPlaceholderScope>
      {opened === undefined ? null : <OpenedInboxItem itemId={opened} />}
    </>
  );
}

function OpenedInboxItem({ itemId }: { readonly itemId: string }) {
  const { listed } = useInboxThread(itemId);

  useSurfaceOpen(PRODUCT_SURFACE.THREAD, itemId);
  useOpenDrawnCount(PRODUCT_SURFACE.THREAD, listed !== undefined);
  useInboxItemSeen(listed);

  return null;
}
