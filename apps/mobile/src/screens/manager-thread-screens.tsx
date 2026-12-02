// manager-thread-screens.tsx -- one thread of a Manager's chat, pushed from the chat: the message it hangs on, its replies, and the box that answers in it, as the panel's Thread tab stands it beside the chat.

import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { askSeededChat } from "@repo/features/manager-chat-ask";
import { CHAT_THREAD_WORDS, managerChatView } from "@repo/features/manager-chat-view";
import { agentName as agentNameOf } from "@repo/features/model-label";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { agentStillWriting } from "@repo/features/task-agents-model";
import type { AppManagerChat } from "@repo/host/app-state";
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
  MentionSuggestions,
  managerThreadItems,
  NO_TOGGLES,
  openCuts,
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
  useOlderChatPages,
  useSentFiles,
  useShownAgent,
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

/** No chat message, which an ask's message is laid in on where nothing of the chat is held yet (`askSeededChat`). */
const NO_CHAT: AppManagerChat = { messages: [] };

/** No row, while the thread is not read yet, the same array every render so nothing read off the rows reads again. */
const NO_ROWS: readonly TranscriptItem[] = [];

/** How a flow finds the thread's box, apart from the chat's own, since on an iPad both stand on screen. */
const TEST_IDS = { FIELD: "thread-composer-field", ATTACH: "thread-composer-attach" } as const;

/** How a flow finds a feed card's box over a thread, apart from the thread page's own. */
const CARD_TEST_IDS = {
  field: "feed-card-composer-field",
  add: "feed-card-composer-attach",
} as const;

/** The thread's own chat box standing at its foot. */
const CHAT_STANDS: ThreadBoxStands = { box: THREAD_BOX.CHAT };

/** What the page says while it reads the chat, and where it could not. */
const READ_WORDS = {
  READING: "Reading the thread",
  FAILED: "The thread could not be read.",
  RETRY: "Try again",
} as const;

/**
 * The box that answers in the thread `root` names: the chat's own composer,
 * its words and photos sent to the chat as a reply in the thread
 * (`useAgentComposer`'s `thread`), with a draft of its own. Note that it
 * leaves out what acts on the Manager rather than on a reply, as the panel's
 * thread box does: Stop, the queue, the model chip, the MCP servers, where
 * it runs, and Talk, since a call's lines land in the chat; so its + attaches
 * photos at once. While it holds one of the reader's replies' words to save
 * in place, it says so with Cancel over the field, as the chat's own box
 * does, and takes no photo.
 */
function ThreadComposer({
  composer,
  note,
  inCard = false,
  replies,
  onUnarchive,
}: {
  readonly composer: ReturnType<typeof useAgentComposer>;
  /** Brings the Manager back while it is archived, which the box's head offers over its field; none while it is not. */
  readonly onUnarchive?: (() => void) | undefined;
  readonly note: string | undefined;
  /** The reader's replies in the thread that did not go, standing in its head over the field, where what holds the box draws none of them, as a feed card draws only the thread's messages. */
  readonly replies?: ReactNode | undefined;
  /** Whether it stands at an Inbox feed card's foot rather than docked over the thread. */
  readonly inCard?: boolean | undefined;
}) {
  const dictated = useDictation(composer.words, composer.onWords);
  const said = useNewestNote([composer.note, dictated.note, note]);

  const head =
    replies === undefined &&
    onUnarchive === undefined &&
    composer.cancelMessageEdit === undefined &&
    composer.skills === undefined &&
    composer.mentions === undefined &&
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
        {composer.mentions === undefined ? null : (
          <MentionSuggestions
            groups={composer.mentions.groups}
            empty={composer.mentions.empty}
            crumb={composer.mentions.crumb}
            onPick={composer.mentions.pick}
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

  // Note that a card's box goes by names of its own, since many cards stand beside a thread's page on an iPad.
  if (inCard) return <ComposerInCard {...props} testIds={CARD_TEST_IDS} />;

  return <Composer {...props} testIds={{ field: TEST_IDS.FIELD, add: TEST_IDS.ATTACH }} />;
}

/**
 * The box that answers in the thread `root` of the Manager `agentId`'s chat
 * at an Inbox feed card's foot (`ThreadComposer`), the same box the
 * thread's page docks, its draft the thread's own (`keptDraft`), so it opens
 * on what the page left typed, and the reader's replies in the thread the
 * service refused over its field with Retry, Edit, and Delete; it reads the
 * Manager's transcript only as the host already holds it, since a card is
 * no transcript, and follows its chat for those replies.
 * Note that a card stands it only while the thread's page stands nowhere
 * (`useThreadBoxClaimed`), so one box at a time writes the thread's words.
 */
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
  // Note that what the reader typed in the Inbox's box while the thread's ask waited comes into this one as it takes its place, as on the thread's page.
  useThreadBoxCarry(agentId, root, CHAT_STANDS, composer.carry);
  // Note that the card's body draws only the thread's messages, so a reply of the reader's the service refused stands in the box's head with Retry, Edit, and Delete, by the key it went under, as the thread's page marks it.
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

/**
 * One thread of a Manager's chat, the agent `id`'s, named by `root`, the
 * message it hangs on: that message alone under its sender's name, a rule
 * counting the replies, the replies in their runs, and the reader's replies
 * on their way after them, each as the chat's channel draws it
 * (`managerThreadItems`), opening at its newest; and at its foot the box
 * that answers in it (`ThreadComposer`). It stands as its own page pushed
 * over the chat (`ManagerThreadScreen`), or on an iPad beside the chat in the
 * system split view's inspector (`ThreadPanel`). It reads the chat's own
 * rows, so it moves as the chat does: a root older than the pages read is
 * read for a page at a time, and a root gone from the chat, as a rewind
 * drops it, says so.
 */
export function ManagerThread({
  id,
  root: named,
  message,
}: {
  readonly id: string;
  /** The thread's root, or one of its replies, whose thread it opens on, as an ask keyed by a reply names it. */
  readonly root: string;
  /** The reply a link names, which the thread lands on once it holds it. */
  readonly message?: string | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const agent = useFollowedAgent(id);
  const shown = useShownAgent(id);
  const onUnarchive = useUnarchive(id, shown);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  // Note that the chat is followed at once, never waiting on the agent's kind, since only a Manager's chat holds threads, so a thread the phone kept draws on the page's first frame.
  const chatHeld = useManagerChat(id, true);
  const kept = heldValue(chatHeld);
  const chatFaces = useChatFaces(shown, readerId);
  const managerName = chatFaces?.managerName ?? (shown === undefined ? "" : agentNameOf(shown));
  // The Manager's ask the thread was opened on, as its Inbox row the phone kept holds it, a push's tap among them.
  const askId = message ?? named;
  const askRow = useManagerAskRows(id).get(askId);
  const live = chatHeld.standing === HELD_STANDING.LIVE;

  // Note that until the chat answers this session, the ask's message is laid in from its Inbox row where the chat the phone kept holds none, as for an ask newer than what was kept, so the thread draws at once and the chat's answer replaces it in place.
  const seeded = useMemo(
    () =>
      live || askRow === undefined
        ? undefined
        : askSeededChat(kept ?? NO_CHAT, named, {
            id: askId,
            digest: askRow.digest,
            authorName: managerName,
          }),
    [live, askRow, kept, named, askId, managerName],
  );

  const chatPage = seeded === undefined || seeded.page === NO_CHAT ? kept : seeded.page;

  // Note that a reply named as the root opens the thread it stands in, landed on it.
  const root =
    seeded?.root ?? chatPage?.messages.find((each) => each.id === named)?.threadRoot ?? named;

  // Note that the thread's page holds its one box while it stands, so its feed card stands its press meanwhile.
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
  // The reader's reactions to the thread's messages, each drawn at once over the messages it reads.
  const reacting = useChatReact(id);
  const older = useOlderChatPages(id, chatPage?.before);
  const composer = useAgentComposer(id, agent, transcript, status, undefined, undefined, root);

  const chatView = useMemo(
    () =>
      chatPage === undefined
        ? undefined
        : managerChatView(reacting.drawn(chatPage.messages), messages ?? [], {
            running,
            sending: chatPage.sending ?? [],
          }),
    [chatPage, reacting, messages, running],
  );

  // Note that the rule over the thread's replies says why it needs the reader, as the chat's summary of it does.
  const threadReasons = useChatThreadReasons(id, chatView);

  // The thread's own messages, its root and its replies, on which a Manager's ask may stand.
  const threadIds = useMemo(
    () =>
      new Set(
        (chatPage?.messages ?? [])
          .filter((each) => each.id === root || each.threadRoot === root)
          .map((each) => each.id),
      ),
    [chatPage?.messages, root],
  );

  // When the thread's newest message was written, once its root is read, which the reader's own mark of the thread is moved past as they read it here (`useManagerThreadLooks`), so the Inbox reads it read.
  const newestAt = useMemo(() => {
    const held = (chatPage?.messages ?? []).filter(
      (each) => each.id === root || each.threadRoot === root,
    );

    if (!held.some((each) => each.id === root && each.threadRoot === null)) return undefined;

    return Math.max(...held.map((each) => each.createdAt));
  }, [chatPage?.messages, root]);

  // Note that New is taken before the looks below move the reader's mark, as the page comes to the front.
  const newLine = useThreadNewLine(id, root, chatView, readerId);

  useManagerThreadLooks(
    newestAt === undefined || shown?.kind !== AGENT_KIND.MANAGER ? undefined : id,
    root,
    newestAt,
  );

  const askLinks = useMemo(
    () => ({ repository: agent?.repository ?? null, openLink }),
    [agent?.repository, openLink],
  );

  // Note that each member's message on an ask's Inbox thread is laid among the thread's own, its answer's card checked at its head, and an ask waiting on another member stands held under its message, as the panel's thread draws them.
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
      chatPage === undefined || chatView === undefined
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
          }),
    [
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
    ],
  );

  // Note that a root older than the pages read is read for, a page at a time, until it stands or the chat's start is read, as the panel's thread tab reads for it; and that a chat the phone kept from an earlier launch that lacks the root is not read further, nor the thread called gone, since the root may be newer than what was kept, so the service's answer is waited on.
  const lacksRoot = live && chatPage !== undefined && items === undefined && older !== undefined;
  const readOlder = older?.onRead;
  useEffect(() => {
    if (lacksRoot) readOlder?.();
  }, [lacksRoot, readOlder]);

  const rows = items ?? NO_ROWS;
  const [reveal, setReveal] = useState<TranscriptReveal | undefined>(undefined);

  // Note that a link to a reply lands on it here once the thread holds it, the chat having found the thread it stands in.
  useEffect(() => {
    if (message === undefined || reveal !== undefined) return;

    if (rows.some((item) => item.place.row === message))
      setReveal({ messageId: message, serial: 1 });
  }, [message, reveal, rows]);
  // A call opened in a turn's work on an answer its page carried cut reads it whole, as the chat's page reads it.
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

  // Note that only a message the chat holds is edited in place, never a reply still on its way or refused, which goes by its send's key.
  const chatMessages = useMemo(
    () => new Set((chatPage?.messages ?? []).map((message) => message.id)),
    [chatPage?.messages],
  );

  // Note that a message of the thread carrying an open ask offers Resolve, as the Inbox resolves its thread.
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

  // A reply of the reader's the service refused, marked Not delivered where it went, with Retry, Edit, and Delete, by the key it went under.
  const sending = chatPage?.sending;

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

  // The thread's own messages by id, its replies the newest first and then its root, on which a Manager's ask may stand. Note that the message the page was opened on comes first, so a thread opened for one ask's Inbox thread, as an answer taken back to edit opens it, holds that ask in its box while it waits on the reader, though a newer one stands in the thread too.
  const threadMessages = useMemo(() => {
    const ids = (chatPage?.messages ?? [])
      .filter((each) => each.id === root || each.threadRoot === root)
      .toSorted((a, b) => b.seq - a.seq)
      .map((each) => each.id);

    return message !== undefined && ids.includes(message)
      ? [message, ...ids.filter((each) => each !== message)]
      : ids;
  }, [chatPage?.messages, root, message]);

  // Note that while an ask on one of the thread's messages waits on the reader the box is the Inbox's, which answers it, as the panel's thread box holds it.
  const { ask, reading: askReading } = useChatThreadAsk(id, threadMessages);
  // Note that the thread's ask is known only once the chat holds the thread's root as well as the Manager's Inbox and the ask's own thread, since a thread opened before its chat is read names no message to find an ask on.
  const askKnown = !askReading && threadMessages.includes(root);

  // Note that what the reader typed goes with the box as one takes the other's place, both ways, so a swap drops nothing typed; while the ask is not yet known no box is recorded as standing, so a box left on another screen carries into the one the ask turns out to hold, never through the chat's on the way.
  useThreadBoxCarry(
    id,
    root,
    !askKnown
      ? undefined
      : ask === undefined
        ? CHAT_STANDS
        : { box: THREAD_BOX.INBOX, itemId: ask.listed.item.id },
    composer.carry,
    // Note that the chat's box stands while the ask is read, so what was typed in it then goes into the ask's box once that takes its place on a first visit.
    CHAT_STANDS,
  );

  const failed = chatHeld.standing === HELD_STANDING.NEVER_FAILED;
  const gone = live && chatPage !== undefined && items === undefined && older === undefined;

  const empty = gone
    ? { title: CHAT_THREAD_WORDS.GONE, symbol: GLYPH.THREAD }
    : {
        title: failed ? READ_WORDS.FAILED : READ_WORDS.READING,
        symbol: failed ? GLYPH.FAILED : GLYPH.THREAD,
        loading: !failed,
        readFailed: failed,
        action: failed
          ? { label: READ_WORDS.RETRY, look: BUTTON_LOOK.BORDERED, onPress: retry }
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

/**
 * A thread of a Manager's chat on its own page, named by the route's `id`
 * and `root`, pushed over the chat on the agent's own stack, as Slack's app
 * pushes a thread, so its back button leads to the chat: always in a compact
 * window, and on an iPad once its split view collapses with a thread open
 * beside the chat (`thread-panel.tsx`).
 */
export function ManagerThreadScreen() {
  const {
    id = "",
    root = "",
    message,
  } = useLocalSearchParams<{
    id: string;
    root: string;
    /** The reply a link names, which the thread lands on once it holds it. */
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
