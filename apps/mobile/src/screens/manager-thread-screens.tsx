import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { askSeededChat } from "@repo/features/manager-chat-ask";
import {
  rootOfThreadRead,
  threadGapsOf,
  threadMessagesOf,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import { CHAT_THREAD_WORDS, managerChatView } from "@repo/features/manager-chat-view";
import { agentName as agentNameOf } from "@repo/features/model-label";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { agentStillWriting } from "@repo/features/task-agents-model";
import type { AppManagerChat, ManagerChatGap } from "@repo/host/app-state";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  AgentTranscript,
  ArchivedNote,
  AskNote,
  BAR_TITLE,
  BUTTON_LOOK,
  Composer,
  ComposerInCard,
  EditingLine,
  GLYPH,
  GlassDock,
  managerThreadItems,
  NO_TOGGLES,
  openCuts,
  ownLinesSince,
  SkillSuggestions,
  shownFiles,
  shownMediaIds,
  shownPictureIds,
  type TranscriptItem,
  type TranscriptReveal,
  type TranscriptToggles,
  toggledAt,
  type UndeliveredLine,
  UndeliveredReply,
  useColors,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useMessageLink } from "../agents/message-link.js";
import { THREAD_BOX, type ThreadBoxStands, useThreadBoxCarry } from "../agents/thread-box-carry.js";
import { useClaimThreadBox } from "../agents/thread-box-claims.js";
import {
  useAgentMedia,
  useAgentTranscript,
  useCardManagerChat,
  useFollowedAgent,
  useHeldTranscript,
  useManagerChat,
  useManagerChatRetry,
  useManagerChatThread,
  useManagerChatThreadRetry,
  useOlderChatPages,
  useReadsThreadsApart,
  useSentFiles,
  useShownAgent,
  useThreadGaps,
  useUnarchive,
  useWholeParts,
} from "../agents/use-agent.js";
import { useAgentComposer } from "../agents/use-agent-composer.js";
import { useChatAskDrawing } from "../agents/use-chat-ask-drawing.js";
import { useChatReact } from "../agents/use-chat-react.js";
import { useChatReminders } from "../agents/use-chat-reminders.js";
import {
  useChatMessageResolve,
  useChatThreadAsk,
  useManagerAskRows,
} from "../agents/use-chat-thread-ask.js";
import { useChatThreadReasons } from "../agents/use-chat-thread-reasons.js";
import { useChatFaces, useManagerThreadLooks, useThreadNewLine } from "../agents/use-managers.js";
import { useMessageActs } from "../agents/use-message-acts.js";
import { usePlaceAddress } from "../agents/use-suggestions.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useNewestNote } from "../newest-note.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import { InboxItemBox } from "./inbox-item-box.js";

const NO_CHAT: AppManagerChat = { messages: [] };

const NO_ROWS: readonly TranscriptItem[] = [];

const NO_GAPS: readonly ManagerChatGap[] = [];

const TEST_IDS = { FIELD: "thread-composer-field", ATTACH: "thread-composer-attach" } as const;

const CARD_TEST_IDS = {
  field: "feed-card-composer-field",
  add: "feed-card-composer-attach",
} as const;

const CHAT_STANDS: ThreadBoxStands = { box: THREAD_BOX.CHAT };

const READ_WORDS = {
  READING: "Reading the thread",
  FAILED: "The thread could not be read.",
  RETRY: "Try again",
} as const;

function ThreadComposer({
  composer,
  note,
  inCard = false,
  replies,
  onUnarchive,
}: {
  readonly composer: ReturnType<typeof useAgentComposer>;
  readonly onUnarchive?: (() => void) | undefined;
  readonly note: string | undefined;
  readonly replies?: ReactNode | undefined;
  readonly inCard?: boolean | undefined;
}) {
  const dictated = useDictation(composer.words, composer.onWords);
  const said = useNewestNote([composer.note, dictated.note, note]);

  const head =
    replies === undefined &&
    onUnarchive === undefined &&
    composer.cancelMessageEdit === undefined &&
    composer.skills === undefined &&
    said === undefined ? undefined : (
      <>
        {replies}
        {onUnarchive === undefined ? null : <ArchivedNote onUnarchive={onUnarchive} />}
        {composer.skills === undefined ? null : (
          <SkillSuggestions
            skills={composer.skills.skills}
            empty={composer.skills.empty}
            onPick={composer.skills.pick}
          />
        )}
        {composer.cancelMessageEdit === undefined ? null : (
          <EditingLine onCancel={composer.cancelMessageEdit} />
        )}
        {said === undefined ? null : <AskNote words={said} />}
      </>
    );

  const props = {
    placeholder: composer.placeholder,
    words: composer.words,
    onWords: composer.onWords,
    sendable: composer.sendable,
    onSend: composer.send,
    onAdd: composer.attach,
    dictation: dictated.dictation,
    onDropPictures: composer.dropPictures,
    onLongPaste: composer.pasteText,
    head,
    focusAsk: composer.focusAsk,
    pills: composer.pills,
  };

  if (inCard) return <ComposerInCard {...props} testIds={CARD_TEST_IDS} />;

  return <Composer {...props} testIds={{ field: TEST_IDS.FIELD, add: TEST_IDS.ATTACH }} />;
}

export function ChatThreadBox({
  agentId,
  root,
}: {
  readonly agentId: string;
  readonly root: string;
}) {
  const agent = useFollowedAgent(agentId);
  const onUnarchive = useUnarchive(agentId, useShownAgent(agentId));
  const transcript = useHeldTranscript(agentId)?.rows;
  const status = agent?.status ?? transcript?.word?.status;
  const composer = useAgentComposer(agentId, agent, transcript, status, undefined, undefined, root);
  useThreadBoxCarry(agentId, root, CHAT_STANDS, composer.carry);
  const sending = useCardManagerChat(agentId)?.rows?.sending;

  const refused = (sending ?? []).flatMap((sent) =>
    sent.threadRoot !== root || sent.refused === undefined
      ? []
      : [
          <UndeliveredReply
            key={sent.clientKey}
            words={sent.text}
            line={{
              why: messageFailureWords(sent.refused.failure),
              newThread: false,
              onRetry: () => composer.undelivered.retry(sent.clientKey),
              onEdit: () => composer.undelivered.edit(sent.clientKey),
              onDelete: () => composer.undelivered.drop(sent.clientKey),
            }}
          />,
        ],
  );

  return (
    <ThreadComposer
      composer={composer}
      note={undefined}
      inCard
      replies={refused.length === 0 ? undefined : refused}
      onUnarchive={onUnarchive}
    />
  );
}

export function ManagerThread({
  id,
  root: named,
  message,
}: {
  readonly id: string;
  readonly root: string;
  readonly message?: string | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const agent = useFollowedAgent(id);
  const shown = useShownAgent(id);
  const onUnarchive = useUnarchive(id, shown);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const chatHeld = useManagerChat(id, true);
  const kept = heldValue(chatHeld);
  const chatFaces = useChatFaces(shown, readerId);
  const managerName = chatFaces?.managerName ?? (shown === undefined ? "" : agentNameOf(shown));
  const askId = message ?? named;
  const askRow = useManagerAskRows(id).get(askId);
  const live = chatHeld.standing === HELD_STANDING.LIVE;
  const apart = useReadsThreadsApart();
  const threadHeld = useManagerChatThread(id, apart ? named : undefined);
  const thread = heldValue(threadHeld);
  const threadFailed = apart && threadHeld.standing === HELD_STANDING.NEVER_FAILED;
  const threadRetry = useManagerChatThreadRetry(id, named);
  const threadGaps = useThreadGaps(id, named);

  const seeded = useMemo(
    () =>
      live || apart || askRow === undefined
        ? undefined
        : askSeededChat(kept ?? NO_CHAT, named, {
            id: askId,
            digest: askRow.digest,
            authorName: managerName,
          }),
    [live, apart, askRow, kept, named, askId, managerName],
  );

  const chatHeldPage = seeded === undefined || seeded.page === NO_CHAT ? kept : seeded.page;

  const chatPage = useMemo(() => {
    if (!apart || thread === undefined) return chatHeldPage;

    return {
      ...(chatHeldPage ?? NO_CHAT),
      messages: withThreadReplies(chatHeldPage?.messages, threadMessagesOf(thread)),
    };
  }, [apart, thread, chatHeldPage]);

  const root =
    seeded?.root ??
    chatPage?.messages.find((each) => each.id === named)?.threadRoot ??
    (apart
      ? (rootOfThreadRead(thread) ??
        chatPage?.messages.find((each) => each.thread?.asked.includes(named) === true)?.id)
      : undefined) ??
    named;

  useClaimThreadBox(id, root);
  const held = useAgentTranscript(id);
  const transcript = held?.rows;
  const messages = transcript?.messages;
  const status = agent?.status ?? transcript?.word?.status ?? shown?.status;
  const writing = status !== undefined && agentStillWriting(status);
  const running = writing ? (agent?.turnId ?? undefined) : undefined;
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const whole = useWholeParts(id);
  const openLink = useOpenLink(shown?.workspaceId);
  const messageLink = useMessageLink(id, shown?.workspaceId);
  const placeAddress = usePlaceAddress(shown?.workspaceId);
  const retry = useManagerChatRetry(id);
  const reacting = useChatReact(id);
  const older = useOlderChatPages(id, apart ? undefined : chatPage?.before);

  const composer = useAgentComposer(
    id,
    agent,
    transcript,
    status,
    undefined,
    undefined,
    root,
    apart ? named : root,
  );

  const [workAt] = useState(() => new Map<string, string>());

  const chatView = useMemo(
    () =>
      chatPage === undefined
        ? undefined
        : managerChatView(reacting.drawn(chatPage.messages), messages ?? [], {
            running,
            sending: chatPage.sending ?? [],
            workAt: apart && thread !== undefined ? workAt : undefined,
          }),
    [chatPage, reacting, messages, running, apart, thread, workAt],
  );

  const threadReasons = useChatThreadReasons(id, chatView);

  const rootLine = chatView?.top.find(
    (line) => line.message.id === root && line.message.threadRoot === null,
  );

  const chatHoldsThread =
    (chatView?.threads.get(root)?.length ?? 0) > 0 || rootLine?.message.thread?.count === 0;

  const ready =
    !apart || thread !== undefined || (threadFailed && rootLine !== undefined && chatHoldsThread);

  const rootSeq = rootLine?.message.seq;
  const [heads] = useState(() => new Set<string>());

  const gaps = useMemo(
    () => (apart ? threadGapsOf(thread, rootSeq) : NO_GAPS),
    [apart, thread, rootSeq],
  );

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

  const newLine = useThreadNewLine(id, root, ready ? chatView : undefined, readerId);

  useManagerThreadLooks(
    newestAt === undefined || shown?.kind !== AGENT_KIND.MANAGER ? undefined : id,
    root,
    newestAt,
  );

  const askLinks = useMemo(
    () => ({ repository: agent?.repository ?? null, openLink }),
    [agent?.repository, openLink],
  );

  const askDrawing = useChatAskDrawing({
    agentId: id,
    thread: threadIds,
    readerId,
    managerName,
    links: askLinks,
    workspaceId: shown?.workspaceId,
  });

  const items = useMemo(
    () =>
      !ready || chatPage === undefined || chatView === undefined
        ? undefined
        : managerThreadItems(chatView, root, messages ?? [], {
            writing: false,
            readerId,
            toggles,
            now: Date.now(),
            pullRequests: [],
            wholePart: whole.read,
            sending: chatPage.sending,
            managerName: chatFaces?.managerName,
            readerName: chatFaces?.readerName,
            placeAddress,
            threadReasons,
            asks: askDrawing.asks,
            newLine,
            chatGaps: gaps,
            heads: apart ? heads : undefined,
          }),
    [
      ready,
      chatPage,
      chatView,
      messages,
      root,
      readerId,
      toggles,
      whole.read,
      chatFaces,
      placeAddress,
      threadReasons,
      askDrawing.asks,
      newLine,
      gaps,
      apart,
      heads,
    ],
  );

  const lacksRoot = live && chatPage !== undefined && items === undefined && older !== undefined;
  const readOlder = older?.onRead;
  useEffect(() => {
    if (lacksRoot) readOlder?.();
  }, [lacksRoot, readOlder]);

  const rows = items ?? NO_ROWS;
  const [reveal, setReveal] = useState<TranscriptReveal | undefined>(undefined);

  useEffect(() => {
    if (message === undefined || reveal !== undefined) return;

    if (rows.some((item) => item.place.row === message))
      setReveal({ messageId: message, serial: 1 });
  }, [message, reveal, rows]);

  const seekAt =
    apart &&
    ready &&
    message !== undefined &&
    reveal === undefined &&
    !rows.some((item) => item.place.row === message)
      ? (thread?.gaps?.[0]?.above ?? thread?.before)
      : undefined;

  const readGap = threadGaps.onRead;
  useEffect(() => {
    if (seekAt !== undefined) readGap(seekAt);
  }, [seekAt, readGap]);
  const cuts = useMemo(() => openCuts(rows), [rows]);
  useEffect(() => whole.ask(cuts), [whole, cuts]);
  const pictureIds = useMemo(() => shownPictureIds(rows), [rows]);
  const pictureSet = useMemo(() => new Set(pictureIds), [pictureIds]);

  const mediaIds = useMemo(
    () => shownMediaIds(rows).filter((each) => !pictureSet.has(each)),
    [rows, pictureSet],
  );

  const pictures = usePictures(PICTURE_OWNER.AGENT, id, pictureIds);
  const media = useAgentMedia(id, mediaIds);
  const sentFiles = useSentFiles(useMemo(() => shownFiles(rows), [rows]));

  const chatMessages = useMemo(
    () => new Set((chatPage?.messages ?? []).map((message) => message.id)),
    [chatPage?.messages],
  );

  const resolveOf = useChatMessageResolve(id);

  const messageActs = useMessageActs({
    agentId: id,
    agent: shown,
    transcript,
    readerId,
    composer,
    calling: false,
    chatMessages,
    resolveOf,
  });

  const reminders = useChatReminders({
    agentId: id,
    chatMessages,
    rows: chatPage?.messages,
    root,
  });

  const sending = chatPage?.sending;
  const [openedAt] = useState(Date.now);

  const ownSending = useMemo(
    () =>
      new Set([...(sending ?? []).map((line) => line.clientKey), ...ownLinesSince(rows, openedAt)]),
    [sending, rows, openedAt],
  );

  const undelivered = useCallback(
    (lineId: string): UndeliveredLine | undefined => {
      const sent = sending?.find((each) => each.clientKey === lineId);

      return sent?.refused === undefined
        ? undefined
        : {
            why: messageFailureWords(sent.refused.failure),
            newThread: false,
            onRetry: () => composer.undelivered.retry(lineId),
            onEdit: () => composer.undelivered.edit(lineId),
            onDelete: () => composer.undelivered.drop(lineId),
          };
    },
    [sending, composer.undelivered],
  );

  const threadMessages = useMemo(() => {
    const held = (chatPage?.messages ?? [])
      .filter((each) => each.id === root || each.threadRoot === root)
      .toSorted((a, b) => b.seq - a.seq)
      .map((each) => each.id);

    const asked = apart
      ? [
          ...(chatPage?.messages.find((each) => each.id === root)?.thread?.asked ?? []),
          ...(thread?.root?.thread?.asked ?? []),
          ...(thread?.asks ?? []).map((item) => item.key),
        ].filter((each) => !held.includes(each))
      : [];

    const ids = [...held, ...new Set(asked)];

    return message !== undefined && ids.includes(message)
      ? [message, ...ids.filter((each) => each !== message)]
      : ids;
  }, [chatPage?.messages, root, message, apart, thread?.asks, thread?.root]);

  const { ask, reading: askReading } = useChatThreadAsk(id, threadMessages);
  const askKnown = !askReading && threadMessages.includes(root);

  useThreadBoxCarry(
    id,
    root,
    !askKnown
      ? undefined
      : ask === undefined
        ? CHAT_STANDS
        : { box: THREAD_BOX.INBOX, itemId: ask.listed.item.id },
    composer.carry,
    CHAT_STANDS,
  );

  const failed = apart ? threadFailed && !ready : chatHeld.standing === HELD_STANDING.NEVER_FAILED;

  const gone = apart
    ? threadHeld.standing === HELD_STANDING.LIVE && rootLine === undefined
    : live && chatPage !== undefined && items === undefined && older === undefined;

  const empty = gone
    ? { title: CHAT_THREAD_WORDS.GONE, symbol: GLYPH.THREAD }
    : {
        title: failed ? READ_WORDS.FAILED : READ_WORDS.READING,
        symbol: failed ? GLYPH.FAILED : GLYPH.THREAD,
        loading: !failed,
        readFailed: failed,
        action: failed
          ? {
              label: READ_WORDS.RETRY,
              look: BUTTON_LOOK.BORDERED,
              onPress: apart ? threadRetry : retry,
            }
          : undefined,
      };

  return (
    <GlassDock
      bar={
        ask === undefined ? (
          <ThreadComposer composer={composer} note={undefined} onUnarchive={onUnarchive} />
        ) : (
          <InboxItemBox listed={ask.listed} readerId={ask.readerId} agentName={managerName} />
        )
      }
    >
      <PicturesProvider owner={PICTURE_OWNER.AGENT} ownerId={id} kind={PRODUCT_PICTURE_KIND.AGENT}>
        <AgentTranscript
          items={rows}
          head={null}
          empty={empty}
          reveal={reveal}
          older={lacksRoot ? older : undefined}
          gaps={apart ? threadGaps : undefined}
          sending={ownSending}
          repository={agent?.repository}
          onOpenLink={openLink}
          onToggle={(item) => setToggles((was) => toggledAt(was, item))}
          onOpenPage={(item) =>
            router.push({
              pathname: onOwnTab("/tasks/agent/[id]/page"),
              params: { id, page: item.page, version: String(item.version), title: item.title },
            })
          }
          mediaSource={(mediaId) =>
            pictureSet.has(mediaId) ? pictures.refOf(mediaId) : media.sources.get(mediaId)
          }
          fileSource={sentFiles.source}
          onRetryFile={sentFiles.retry}
          onRetryMedia={(mediaId) =>
            pictureSet.has(mediaId) ? pictures.retry(mediaId) : media.retry(mediaId)
          }
          onOpenAddress={openInSafari}
          messageLink={messageLink}
          messageMore={messageActs.more}
          messageGroups={reminders.groups}
          messageReminded={reminders.reminded}
          channel={chatFaces?.faces}
          onReact={reacting.react}
          undelivered={undelivered}
          inboxReply={askDrawing.inboxReply}
          chatAsk={askDrawing.chatAsk}
        />
      </PicturesProvider>
      {reminders.sheet}
    </GlassDock>
  );
}

export function ManagerThreadScreen() {
  const {
    id = "",
    root = "",
    message,
  } = useLocalSearchParams<{
    id: string;
    root: string;
    message?: string;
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
      <ManagerThread id={id} root={root} message={message} />
    </>
  );
}
