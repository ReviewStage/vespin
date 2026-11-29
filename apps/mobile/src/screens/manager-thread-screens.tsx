// manager-thread-screens.tsx -- one thread of a Manager's chat, pushed from the chat: the message it hangs on, its replies, and the box that answers in it, as the panel's Thread tab stands it beside the chat.

import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { holderRepository, holderTask, holderWorkspaceId } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { CHAT_THREAD_WORDS, managerChatView } from "@repo/features/manager-chat-view";
import { agentName as agentNameOf } from "@repo/features/model-label";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { agentStillWriting } from "@repo/features/task-agents-model";
import { selectInboxReader, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  AgentTranscript,
  AskNote,
  BAR_TITLE,
  BUTTON_LOOK,
  Composer,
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
import { useCallback, useEffect, useMemo, useState } from "react";
import { useMessageLink } from "../agents/message-link.js";
import {
  useAgentMedia,
  useAgentTranscript,
  useFollowedAgent,
  useManagerChat,
  useManagerChatRetry,
  useOlderChatPages,
  useSentFiles,
  useShownAgent,
  useWholeParts,
} from "../agents/use-agent.js";
import { useAgentComposer } from "../agents/use-agent-composer.js";
import { useChatThreadAsk } from "../agents/use-chat-thread-ask.js";
import { useChatFaces } from "../agents/use-managers.js";
import { useMessageActs } from "../agents/use-message-acts.js";
import { usePlaceAddress } from "../agents/use-suggestions.js";
import { appStateQuery } from "../host/app-state-query.js";
import { type InboxThreadHeld, useReadOnOpen, useThreadMedia } from "../inbox/use-inbox.js";
import { useThreadAnswer, useUndeliveredShown } from "../inbox/use-thread-answer.js";
import { useNewestNote } from "../newest-note.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import {
  ThreadComposer as AskComposer,
  type OptionMediaDoors,
  openAskMedia,
  undeliveredLineOf,
} from "./inbox-ask.js";

/** No row, while the thread is not read yet, the same array every render so nothing read off the rows reads again. */
const NO_ROWS: readonly TranscriptItem[] = [];

/** How a flow finds the thread's box, apart from the chat's own, since on an iPad both stand on screen. */
const TEST_IDS = { FIELD: "thread-composer-field", ATTACH: "thread-composer-attach" } as const;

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
}: {
  readonly composer: ReturnType<typeof useAgentComposer>;
  readonly note: string | undefined;
}) {
  const dictated = useDictation(composer.words, composer.onWords);
  const said = useNewestNote([composer.note, dictated.note, note]);

  const head =
    composer.cancelMessageEdit === undefined &&
    composer.skills === undefined &&
    composer.mentions === undefined &&
    said === undefined ? undefined : (
      <>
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

  return (
    <Composer
      placeholder={composer.placeholder}
      words={composer.words}
      onWords={composer.onWords}
      sendable={composer.sendable}
      onSend={composer.send}
      onAdd={composer.attach}
      dictation={dictated.dictation}
      onDropPictures={composer.dropPictures}
      onLongPaste={composer.pasteText}
      head={head}
      testIds={{ field: TEST_IDS.FIELD, add: TEST_IDS.ATTACH }}
      focusAsk={composer.focusAsk}
      pills={composer.pills}
    />
  );
}

/**
 * The thread's box while the Manager's ask on one of its messages waits on
 * the reader (`useChatThreadAsk`): the Inbox's own box over that ask's
 * thread, its controls standing over the field, as the panel's thread box
 * holds a chat ask, so Send answers through the Inbox with the note beside
 * it; and the ask's thread marked read as it stands, as opening it in the
 * Inbox marks it. Once answered, the chat's own box comes back.
 */
function ChatAskBox({
  listed,
  readerId,
  agentName,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly agentName: string;
}) {
  const { holder, item } = listed;
  const answer = useThreadAnswer(listed, readerId);
  // Note that an answer that did not go stands over the ask with Retry, Edit, and Delete, since the chat's thread draws no Inbox reply of its own, as the Inbox's thread draws it at its foot.
  const undelivered = useUndeliveredShown(item);
  const workspaceId = holderWorkspaceId(holder);
  const openLink = useOpenLink(workspaceId);
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);
  useReadOnOpen(listed);

  // Note that only the ask's option files are read here, since the chat draws the thread's own messages.
  const media = useMemo(() => openAskMedia(item), [item]);

  const { sources, retry } = useThreadMedia(item.id, media);
  const task = holderTask(holder);

  const doors: OptionMediaDoors = {
    source: (attachmentId) => sources.get(attachmentId),
    retry,
    openPage: (page) =>
      openLink(
        linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: page.place.taskId, pageId: page.pageId },
          workspaceStep,
        ),
      ),
    openLink,
    openVideoElsewhere: () =>
      openInSafari(
        linkOf(
          { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id },
          workspaceStep,
        ),
      ),
    repository: holderRepository(holder),
  };

  return (
    <AskComposer
      item={item}
      answer={answer}
      agentName={agentName}
      place={{ workspaceId, taskId: task?.id, repository: holderRepository(holder) }}
      doors={doors}
      replies={
        undelivered.lines.length === 0
          ? undefined
          : undelivered.lines.map((line) => (
              <UndeliveredReply
                key={line.key}
                words={line.text}
                line={undeliveredLineOf(line, answer)}
              />
            ))
      }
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
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const chatHeld = useManagerChat(id, shown?.kind === AGENT_KIND.MANAGER);
  const chatPage = chatHeld?.rows;
  // Note that a reply named as the root opens the thread it stands in, landed on it.
  const root = chatPage?.messages.find((each) => each.id === named)?.threadRoot ?? named;
  const held = useAgentTranscript(id);
  const transcript = held?.rows;
  const messages = transcript?.messages;
  const status = agent?.status ?? transcript?.word?.status ?? shown?.status;
  const writing = status !== undefined && agentStillWriting(status);
  const running = writing ? (agent?.turnId ?? undefined) : undefined;
  const chatFaces = useChatFaces(shown, readerId);
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const whole = useWholeParts(id);
  const openLink = useOpenLink(shown?.workspaceId);
  const messageLink = useMessageLink(id, shown?.workspaceId);
  const placeAddress = usePlaceAddress(shown?.workspaceId);
  const retry = useManagerChatRetry(id);
  const older = useOlderChatPages(id, chatPage?.before);
  const composer = useAgentComposer(id, agent, transcript, status, undefined, undefined, root);

  const items = useMemo(
    () =>
      chatPage === undefined
        ? undefined
        : managerThreadItems(
            managerChatView(chatPage.messages, messages ?? [], {
              running,
              sending: chatPage.sending ?? [],
            }),
            root,
            messages ?? [],
            {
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
            },
          ),
    [chatPage, messages, running, root, readerId, toggles, whole.read, chatFaces, placeAddress],
  );

  // Note that a root older than the pages read is read for, a page at a time, until it stands or the chat's start is read, as the panel's thread tab reads for it.
  const lacksRoot = chatPage !== undefined && items === undefined && older !== undefined;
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

  const messageActs = useMessageActs({
    agentId: id,
    agent: shown,
    transcript,
    readerId,
    composer,
    calling: false,
    chatMessages,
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

  // The thread's own messages by id, its replies the newest first and then its root, on which a Manager's ask may stand.
  const threadMessages = useMemo(
    () =>
      (chatPage?.messages ?? [])
        .filter((each) => each.id === root || each.threadRoot === root)
        .toSorted((a, b) => b.seq - a.seq)
        .map((each) => each.id),
    [chatPage?.messages, root],
  );

  // Note that while an ask on one of the thread's messages waits on the reader the box is the Inbox's, which answers it, as the panel's thread box holds it.
  const ask = useChatThreadAsk(id, threadMessages);

  const failed = chatHeld?.failed === true;
  const gone = chatPage !== undefined && items === undefined && older === undefined;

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
          <ThreadComposer composer={composer} note={undefined} />
        ) : (
          <ChatAskBox
            listed={ask.listed}
            readerId={ask.readerId}
            agentName={chatFaces?.managerName ?? (shown === undefined ? "" : agentNameOf(shown))}
          />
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
          channel={chatFaces?.faces}
          undelivered={undelivered}
        />
      </PicturesProvider>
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
