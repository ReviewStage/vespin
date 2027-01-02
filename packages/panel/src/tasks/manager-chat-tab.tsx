import { bootHolds } from "@repo/features/agent-boot";
import { endLineReason } from "@repo/features/agent-continue-model";
import { continuedEndLine, endLineParts } from "@repo/features/agent-end-line";
import { goalRuns } from "@repo/features/agent-goal-model";
import { computerAppsOf } from "@repo/features/agent-parts";
import { usagePayingHarness } from "@repo/features/agent-runtime-models";
import { teammateStarter } from "@repo/features/agent-starter";
import { turnUnderWay } from "@repo/features/agent-status";
import {
  type AgentChatSendParams,
  type ManagerChatSending,
  type SendingMessage,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import { AGENT_MACHINE, type AgentSummary, isUploadedAttachment } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { INBOX_EVENT_WORDS } from "@repo/features/inbox-list-model";
import {
  answerCopyWords,
  type InboxItem,
  type InboxMessage,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import {
  CHAT_THREAD_LINE,
  type ChatAskQuiet,
  type ChatAskResolve,
  type ChatThreadAsk,
  chatLineAnswer,
  chatLineOpens,
  chatLineSettled,
  chatThreadAsk,
  chatThreadLinesWithQuiet,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  rootOfThreadRead,
  type ThreadReadGap,
  threadGapsOf,
  threadLineMessage,
  threadMessagesOf,
  threadRootOf,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import {
  newestChatPage,
  type PendingThreadReply,
} from "@repo/features/manager-chat-thread-summary";
import {
  CHAT_LANDING,
  CHAT_RUN_ALONE,
  CHAT_THREAD_RESOLVE_WORDS,
  type ChatRunMark,
  type ChatRunPlace,
  chatMessageLanding,
  chatPinnedWords,
  chatSendingPlaces,
  type ManagerChatLine,
  managerChatView,
  managerWorkingLine,
} from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { managerAsk } from "@repo/features/manager-greeting";
import type { MessageFileChip } from "@repo/features/message-files";
import type { MadeThing } from "@repo/features/message-made-model";
import { messageLinksIn, QUOTE_PLACE } from "@repo/features/message-preview-wire";
import {
  type NewLineMark,
  newLineAt,
  newLineHolds,
  paneNewLineOf,
  wroteThroughOf,
} from "@repo/features/new-line-model";
import { OLDER_READ } from "@repo/features/older-reads";
import { unreadThroughOf } from "@repo/features/read-mark";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { dayText, sameDay } from "@repo/features/time-format";
import { TIME_LOOK } from "@repo/features/time-look";
import { writeViaOf } from "@repo/features/write-via";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EmptyState, Spinner, STATUS_TONE } from "@repo/ui";
import {
  CONVERSATION_ALIGN,
  Conversation,
  ConversationContent,
  type ConversationPlace,
  ConversationRows,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import { GLYPH } from "@repo/ui/icons";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useUntilFound } from "@repo/ui/use-until-found";
import type { VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AgentActAnswer } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { viaMarkOf } from "../app-marks.js";
import { useDraftWriter } from "../composer-drafts.js";
import { selectDemoRun } from "../demo-run.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useFindOpen } from "../find-in-tab.js";
import { chatSlackAuthor, useMemberDirectory, usePerson } from "../member-directory.js";
import { keepHeldUpload, keepPictureRead } from "../picture-query.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { QUERY_ROOT } from "../query-keys.js";
import { SCROLL_SURFACE } from "../scroll-jank.js";
import { SlackThreadMark } from "../slack-thread.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoor } from "../steady-door.js";
import { Time } from "../time.js";
import { useToast } from "../toast.js";
import { selectMessageSlice, useAppStateSlice } from "../use-app-state.js";
import { type FindRow, useVirtualFind } from "../virtual-find.js";
import {
  ApprovalsProvider,
  heldCallPart,
  showWaitingCall,
  useAgentApprovals,
  useApprovingSend,
  useTurnAsks,
} from "./agent-approvals.js";
import { AgentBootLine, bootLineOf } from "./agent-boot-line.js";
import { type AgentBox, threadReplyBox, useAgentBox } from "./agent-box.js";
import { BUTTON, type ComposerWords } from "./agent-composer.js";
import { AgentComposerDock, boxTakesWords } from "./agent-composer-dock.js";
import { AgentEndRow } from "./agent-end-row.js";
import { useCallRoute } from "./agent-machines.js";
import {
  agentLines,
  type ConnectFailure,
  macOwnerOf,
  providerOf,
  SENT_LINE_STATE,
  type SentLine,
  tabTurnOf,
  WORKING_PHASE,
  workingLineWords,
} from "./agent-model.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { type DelegationDoors, LOG_ROW_CLASS, ToolCallView, TurnWorkRows } from "./agent-tab.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { ManagerChatSkeleton, ManagerThreadSkeleton } from "./agent-tab-skeleton.js";
import { useCallableAgents } from "./agent-talk.js";
import {
  ChannelMessage,
  NewMessagesRule,
  newMessagesStandingOf,
  ThreadRule,
} from "./channel-message.js";
import { useChatEditHistory } from "./chat-edit-history.js";
import { useMessageActions } from "./chat-message-actions.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { useSoughtThread } from "./chat-reads.js";
import { useChatRowActions } from "./chat-row-actions.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { ChatWorkingLine, useLiveWorkToggle } from "./chat-working-line.js";
import { caretAtEnd, useChiefComposerAsks } from "./chief-composer.js";
import { ChiefModelsUnread, isOwnChiefOfStaff, useChiefBox } from "./chief-setup.js";
import { ChiefStartCard, useChiefStart } from "./chief-welcome.js";
import { CHIEF_START_SHOWN, chiefChatFresh } from "./chief-welcome-model.js";
import { ComputerDock, useAppsDocked } from "./computer-dock.js";
import { useDeckSent } from "./deck-sent.js";
import { DeviceHoldDock } from "./device-hold-dock.js";
import {
  AskQuietMessage,
  ChatRowAnswered,
  PooledAskAnswer,
  PooledAskResolved,
} from "./feed-message.js";
import { filesByName, markedPictureFiles } from "./file-chips.js";
import { type HeldReply, HeldReplyMessage, heldRepliesOn, useReaderAuthor } from "./held-reply.js";
import { FirstJobs, type Hired, useTeamHire } from "./hire-team.js";
import { InboxPictures } from "./inbox-pictures.js";
import { sameFields, useKept } from "./kept-draws.js";
import { useLinkedSendAsk } from "./linked-send-ask.js";
import { LogGap } from "./log-gap.js";
import {
  AsksInThreadProvider,
  ChatMessageAsk,
  ChatThreadBox,
  type ManagerAsks,
  ManagerAsksProvider,
  ThreadHeldReplies,
  useChatAsks,
  useMessageAsks,
  useMessageResolve,
  useRevealedAskRead,
  useThreadWaits,
  withThreadAsks,
} from "./manager-chat-ask.js";
import { type ChatEdit, useChatEdit } from "./manager-chat-edit.js";
import { ChatDayRule, ManagerChatIntro } from "./manager-chat-intro.js";
import {
  useManagerChatLooks,
  useManagerThreadLooks,
  useManagerThreadMarkUnread,
} from "./manager-chat-looks.js";
import { type ChatPin, chatPinnedBy, useChatPin } from "./manager-chat-pins.js";
import { type ChatReact, ChatReactions, useChatReact } from "./manager-chat-reactions.js";
import { type ThreadOlderAsk, useManagerChatReads } from "./manager-chat-reads.js";
import {
  type ChatThreadDelete,
  threadDeleteOffer,
  useChatThreadDelete,
} from "./manager-chat-thread-delete.js";
import {
  ChatSlackMark,
  MessageSlackMark,
  THREAD_WORDS,
  ThreadAskRule,
  ThreadSummary,
  useChatPlace,
  useThreadDoors,
} from "./manager-chat-threads.js";
import { useManagerNameOf } from "./manager-name.js";
import { chatLaterSubject, type MessageLaters, useMessageLaters } from "./message-later.js";
import { CHAT_MESSAGE_GONE, useMessageAsked, useMessageReveal } from "./message-links.js";
import { type ChatMade, useMessagesMade } from "./message-made.js";
import { MessageMadeChips } from "./message-made-chips.js";
import { PhoneDock } from "./phone-dock.js";
import { threadIn, useReaderThreads } from "./reader-threads.js";
import { REPLY_SCOPE, ReplyToSelection, useBoxReplyDoor } from "./reply-to-selection.js";
import { ResolvedThreadRow, ResolvedThreadsFold } from "./resolved-thread-row.js";
import {
  type ResolvedThreads,
  resolvedSince,
  threadStandingOf,
  useResolvedThreads,
} from "./resolved-threads.js";
import { SetupResultCards } from "./setup-card.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { SlackUnsentLine } from "./slack-unsent-line.js";
import { firstJobsOf } from "./starter-team.js";
import { ThreadGallery } from "./thread-gallery.js";
import { chatThreadMedia, type ThreadMediaLine } from "./thread-gallery-media.js";
import { olderStanding, type ThreadOlder, useMessagesOpenSpan } from "./thread-rows.js";
import { newestThreadMessage, useThreadSuggestAsk } from "./thread-suggest.js";
import { type AgentThreads, ThreadsDock } from "./threads-dock.js";
import { TranscriptAgent } from "./transcript-agent.js";
import { CallPlaceProvider } from "./transcript-blocks.js";
import { OlderReadFailed, TranscriptReadFailed } from "./transcript-read-failed.js";
import {
  NotSentLine,
  UndeliveredLines,
  useLineRemedies,
  useSentLineMarks,
} from "./undelivered-mark.js";
import { UsageHoldDock } from "./usage-hold.js";
import {
  agentDraftPlace,
  fileUrl,
  type MessageSender,
  type MessageUnsender,
  useAgentComposer,
} from "./use-agent-composer.js";
import { useAgentEndDoors } from "./use-agent-end-doors.js";
import { useAgentTranscript } from "./use-agent-transcript.js";
import type { AgentsControl } from "./use-agents.js";
import { useWholePartDoor, WholePartsProvider } from "./whole-parts.js";

const THREAD_SURFACES = [SURFACE_KIND.THREAD] as const;

const CHAT_SURFACES = [SURFACE_KIND.CHAT] as const;

interface ChatReadFailure {
  readonly cause: unknown;
  readonly retry: () => void;
}

interface ChatManagerLook {
  readonly agentId: string;
  readonly name: string;
  readonly face: ManagerFaceValue | undefined;
}

interface ChatDoors {
  readonly agentId: string;
  readonly manager: ChatManagerLook;
  readonly readerId: string | undefined;
  readonly delegation: DelegationDoors;
  readonly thread?: ChatThreadDoors | undefined;
  readonly react: ChatReact;
  readonly pin: ChatPin;
  readonly edit: ChatEdit;
  readonly deleteThread: ChatThreadDelete;
  readonly resolved: ResolvedThreads | undefined;
  readonly markUnread?: ((message: ManagerChatLiveMessage) => void) | undefined;
  readonly later: MessageLaters;
  readonly made: ChatMade;
  readonly rollsUp: boolean;
}

interface ChatThreadDoors {
  readonly replies: ReadonlyMap<string, readonly ManagerChatLine[]>;
  readonly sending?: ReadonlyMap<string, readonly PendingThreadReply[]> | undefined;
  readonly open: string | undefined;
  readonly onOpen: (root: string) => void;
  readonly live: ReadonlySet<string>;
}

interface RowThread {
  readonly summary: ReactNode;
  readonly onOpen: (() => void) | undefined;
  readonly open: boolean;
}

function slackMarkOf(message: ManagerChatLiveMessage): ReactNode {
  if (message.slackMirrored === true) return <ChatSlackMark message={message} />;

  if (message.slackMessageUrl !== undefined)
    return <MessageSlackMark href={message.slackMessageUrl} />;

  return message.slackWritten === true ? <SlackThreadMark /> : null;
}

function threadOf(
  message: Pick<ManagerChatLiveMessage, "id" | "threadRoot" | "thread">,
  doors: ChatDoors,
): RowThread {
  const { thread } = doors;

  if (thread === undefined) return { summary: null, onOpen: undefined, open: false };
  const root = message.threadRoot ?? message.id;
  const onOpen = () => thread.onOpen(root);

  return {
    onOpen,
    open: thread.open === root,
    summary: (
      <ThreadSummary
        agentId={doors.agentId}
        root={root}
        replies={thread.replies.get(root)}
        sending={thread.sending?.get(root)}
        summary={message.threadRoot === null ? message.thread : undefined}
        live={thread.live.has(root)}
        face={doors.manager.face}
        open={thread.open === root}
        onOpen={onOpen}
      />
    ),
  };
}

function useThreadResolveItem(
  message: ManagerChatLiveMessage,
  doors: ChatDoors,
): MenuAction | undefined {
  const { resolved, thread } = doors;
  const replies = thread?.replies.get(message.id);

  const waiting = useThreadWaits(doors.agentId, message.id, [
    ...(message.thread?.asked ?? []),
    ...(replies ?? []).map((reply) => reply.message.id),
  ]);

  if (resolved === undefined || thread === undefined || message.threadRoot !== null || waiting)
    return undefined;
  const standing = threadStandingOf(message, replies);

  return standing.count === 0
    ? undefined
    : {
        label: CHAT_THREAD_RESOLVE_WORDS.RESOLVE,
        icon: <GLYPH.RESOLVED aria-hidden="true" />,
        onSelect: () => resolved.resolve(message.id, standing),
      };
}

function madeUnder(
  message: ManagerChatLiveMessage,
  doors: ChatDoors,
): readonly MadeThing[] | undefined {
  const rolled = doors.rollsUp && message.threadRoot === null;

  return (rolled ? doors.made.rolled : doors.made.own).get(message.id);
}

function chatMessagePlace(doors: ChatDoors, messageId: string): LinkDestination {
  return { kind: LINK_DESTINATION.MESSAGE, agentId: doors.agentId, messageId };
}

function sentTime(at: number): ReactNode {
  return <Time at={at} look={TIME_LOOK.DAY} />;
}

function managerActor(manager: ChatManagerLook): Actor {
  return {
    kind: ACTOR_KIND.AGENT,
    agentId: manager.agentId,
    name: manager.name,
    provider: undefined,
    state: ACTOR_STATE.REST,
    face: manager.face,
  };
}

function ManagerName({ manager }: { manager: ChatManagerLook }): ReactNode {
  return <ActorRef actor={managerActor(manager)} nameOnly />;
}

function ManagerAvatar({ manager }: { manager: ChatManagerLook }): ReactNode {
  return <ActorRef actor={managerActor(manager)} size={ACTOR_SIZE.CARD} faceOnly />;
}

function useWorkToggle(): ChatWorkToggle {
  const [shown, setShown] = useState(false);

  return { shown, onToggle: () => setShown((was) => !was), onShow: () => setShown(true) };
}

function ManagerMessage({
  line,
  doors,
  work,
  setups,
}: {
  line: ManagerChatLine;
  doors: ChatDoors;
  work: ReactNode | null;
  setups?: ReactNode;
}): ReactNode {
  const { message, place } = line;
  const thread = threadOf(message, doors);
  const toggle = useWorkToggle();
  const workToggle = work === null ? undefined : toggle;
  const link = chatMessagePlace(doors, message.id);
  const { markUnread } = doors;
  const onMarkUnread = markUnread === undefined ? undefined : () => markUnread(message);
  const resolve = useMessageResolve(message.id);
  const later = doors.later(chatLaterSubject(doors.agentId, message.id));

  const history = useChatEditHistory(
    doors.agentId,
    message,
    <ActorRef actor={managerActor(doors.manager)} chip />,
  );

  const actions = useChatRowActions({
    agentId: doors.agentId,
    message,
    answer: line,
    readerId: doors.readerId,
    edit: doors.edit,
    react: doors.react,
    pin: doors.pin,
    onThread: thread.onOpen,
    link,
    onMarkUnread,
    work: workToggle,
    resolve,
    resolveThread: useThreadResolveItem(message, doors),
    later,
  });

  const finding = useFindOpen();
  const workDrawn = work !== null && (toggle.shown || finding);

  const workRest = useUntilFound<HTMLDivElement>(workDrawn && !toggle.shown, toggle.onShow);
  const asks = useMessageAsks(message.id);

  return (
    <ChatMessageBody agentId={doors.agentId} message={message}>
      {(body) => (
        <>
          <ChannelMessage
            messageId={message.id}
            avatar={<ManagerAvatar manager={doors.manager} />}
            name={<ManagerName manager={doors.manager} />}
            at={sentTime(message.createdAt)}
            sentAt={message.createdAt}
            mark={slackMarkOf(message)}
            continues={!place.opens}
            settled={chatLineSettled(line)}
            pinned={chatPinnedWords(message)}
            pinnedBy={chatPinnedBy(message)}
            open={thread.open}
            asks={asks}
            later={later?.mark}
            contextMenu={actions.contextMenu}
            held={actions.held}
            edited={message.editedAt !== null}
            editing={actions.editor !== undefined}
            history={history}
            actions={actions.bar}
            under={
              <>
                <SlackUnsentLine
                  message={message}
                  manager={doors.manager}
                  readerId={doors.readerId}
                />
                <ChatMessageAsk messageId={message.id} />
                {setups}
                <ChatReactions message={message} react={doors.react} agent={doors.manager} />
                <MessageMadeChips made={madeUnder(message, doors)} />
                {workDrawn ? (
                  <div ref={workRest} data-turn-work="">
                    {work}
                  </div>
                ) : null}
                {thread.summary}
              </>
            }
          >
            <ChatRowAnswered
              line={line}
              editor={actions.editor}
              body={{
                files: body.files,
                words:
                  body.words === null ? null : (
                    <div className="contents" {...{ [REPLY_SCOPE]: "" }}>
                      {body.words}
                    </div>
                  ),
              }}
            />
          </ChannelMessage>
          {actions.menu}
        </>
      )}
    </ChatMessageBody>
  );
}

function PersonMessage({ line, doors }: { line: ManagerChatLine; doors: ChatDoors }): ReactNode {
  const { message } = line;
  const own = message.authorUserId !== null && message.authorUserId === doors.readerId;

  const sender = usePerson(
    message.authorUserId === null
      ? undefined
      : { userId: message.authorUserId, name: message.authorName },
    chatSlackAuthor(message),
  );

  const avatar = <ActorRef actor={sender} size={ACTOR_SIZE.CARD} faceOnly />;
  const name = <ActorRef actor={sender} nameOnly byName />;

  return (
    <ChatMessageBody agentId={doors.agentId} message={message}>
      {(body) => (
        <PersonMessageRow
          line={line}
          doors={doors}
          own={own}
          sender={sender}
          avatar={avatar}
          name={name}
          body={body}
        />
      )}
    </ChatMessageBody>
  );
}

function PersonMessageRow({
  line,
  doors,
  own,
  sender,
  avatar,
  name,
  body,
}: {
  line: ManagerChatLine;
  doors: ChatDoors;
  own: boolean;
  sender: Actor;
  avatar: ReactNode;
  name: ReactNode;
  body: SentMessageBody;
}): ReactNode {
  const { message, place } = line;
  const thread = threadOf(message, doors);
  const { markUnread } = doors;
  const later = doors.later(chatLaterSubject(doors.agentId, message.id));

  const history = useChatEditHistory(
    doors.agentId,
    message,
    <ActorRef actor={sender} byName chip />,
  );

  const actions = useChatRowActions({
    agentId: doors.agentId,
    message,
    answer: line,
    readerId: doors.readerId,
    edit: doors.edit,
    react: doors.react,
    pin: doors.pin,
    onThread: thread.onOpen,
    link: chatMessagePlace(doors, message.id),
    onMarkUnread: markUnread === undefined ? undefined : () => markUnread(message),
    resolveThread: useThreadResolveItem(message, doors),
    later,
    deleteThread: own
      ? threadDeleteOffer(
          message,
          message.authorUserId ?? undefined,
          Math.max(message.thread?.count ?? 0, doors.thread?.replies.get(message.id)?.length ?? 0),
          doors.deleteThread,
        )
      : undefined,
  });

  return (
    <>
      <ChannelMessage
        messageId={message.id}
        avatar={avatar}
        name={name}
        via={viaMarkOf(writeViaOf(message))}
        at={sentTime(message.createdAt)}
        sentAt={message.createdAt}
        mark={slackMarkOf(message)}
        continues={!place.opens}
        settled={chatLineSettled(line)}
        pinned={chatPinnedWords(message)}
        pinnedBy={chatPinnedBy(message)}
        open={thread.open}
        later={later?.mark}
        contextMenu={actions.contextMenu}
        held={actions.held}
        edited={message.editedAt !== null}
        editing={actions.editor !== undefined}
        history={history}
        actions={actions.bar}
        under={
          <>
            <SlackUnsentLine message={message} manager={doors.manager} readerId={doors.readerId} />
            <ChatReactions message={message} react={doors.react} agent={doors.manager} />
            <MessageMadeChips made={madeUnder(message, doors)} />
            {thread.summary}
          </>
        }
      >
        <ChatRowAnswered line={line} body={body} editor={actions.editor} />
      </ChannelMessage>
      {actions.menu}
    </>
  );
}

function SendingLine({
  line,
  place,
  readerId,
  doors,
}: {
  line: SentLine;
  place: ChatRunPlace;
  readerId: string | undefined;
  doors?: ChatDoors | undefined;
}): ReactNode {
  const refused = line.state !== SENT_LINE_STATE.PENDING;
  const going = refused ? undefined : doors;
  const thread = going && threadOf({ id: line.id, threadRoot: null }, going);
  const { members } = useMemberDirectory();
  const name = members?.find((member) => member.userId === readerId)?.name ?? "";
  const reader = usePerson(readerId === undefined ? undefined : { userId: readerId, name });

  const files = line.attachments.map(
    (file): MessageFileChip => ({ name: file.name, mediaType: file.mediaType, url: fileUrl(file) }),
  );

  const marked = markedPictureFiles(line.text, files);

  const actions = useMessageActions({
    words: marked.words,
    files: filesByName(marked.files),
    onThread: thread?.onOpen,
    link: going && chatMessagePlace(going, line.id),
    ...useLineRemedies(line.id),
  });

  return (
    <SentMessage files={files} words={line.text} sending={!refused}>
      {(body) => (
        <div data-message-id={line.id} data-undelivered={refused ? "" : undefined}>
          <ChannelMessage
            avatar={<ActorMark actor={reader} size={ACTOR_SIZE.CARD} />}
            name={name}
            at={refused ? sentTime(line.sentAt) : undefined}
            continues={!place.opens}
            faded={refused}
            open={thread?.open}
            contextMenu={actions.contextMenu}
            held={actions.held}
            actions={actions.bar}
            under={refused ? <NotSentLine messageId={line.id} /> : thread?.summary}
          >
            {body.files}
            {body.words}
          </ChannelMessage>
          {actions.menu}
        </div>
      )}
    </SentMessage>
  );
}

type SentFiles = Map<string, NonNullable<SendingMessage["files"]>>;

function filesOf(
  client: QueryClient,
  agentId: string,
  kept: SentFiles,
  message: ManagerChatSending,
): SendingMessage["files"] {
  const sent = kept.get(message.clientKey);

  if (sent !== undefined || message.attachments === undefined) return sent;

  const files = message.attachments.map((file) => {
    const id = crypto.randomUUID();
    const url = fileUrl(file);

    if (isUploadedAttachment(file)) keepHeldUpload(agentId, id, file);

    if (url !== "") keepPictureRead(client, agentId, id, url);

    return { name: file.name, mediaType: file.mediaType, id };
  });

  kept.set(message.clientKey, files);

  return files;
}

function sendingLinesOf(
  sending: readonly ManagerChatSending[] | undefined,
  files: (message: ManagerChatSending) => SendingMessage["files"],
): readonly SendingMessage[] {
  return (sending ?? []).map((message) => {
    const held = files(message);

    return {
      id: message.clientKey,
      clientKey: message.clientKey,
      text: message.text,
      sentAt: message.sentAt,
      steers: false,
      ...(held === undefined || held.length === 0 ? undefined : { files: held }),
      ...(message.sentBy === undefined ? undefined : { sentBy: message.sentBy }),
      ...(message.refused === undefined ? undefined : { refused: message.refused }),
    };
  });
}

function rootSendingOf(
  sending: readonly ManagerChatSending[] | undefined,
  root: string,
): SentLine | undefined {
  const held = sending?.find(
    (message) => message.clientKey === root && message.refused === undefined,
  );

  return (
    held && {
      id: held.clientKey,
      clientKey: held.clientKey,
      text: held.text,
      attachments: held.attachments ?? [],
      steers: false,
      sentAt: held.sentAt,
      state: SENT_LINE_STATE.PENDING,
    }
  );
}

const CHAT_ROW = {
  INTRO: "intro",
  DAY: "day",
  MESSAGE: "message",
  ANSWER: "answer",
  RESOLVED: "resolved",
  QUIET: "quiet",
  RULE: "rule",
  SENDING: "sending",
  HELD: "held",
  GAP: "gap",
  FOLD: "fold",
} as const;

type ChatRow =
  | {
      readonly kind: typeof CHAT_ROW.FOLD;
      readonly key: string;
      readonly lines: readonly ManagerChatLine[];
    }
  | { readonly kind: typeof CHAT_ROW.INTRO; readonly key: string }
  | { readonly kind: typeof CHAT_ROW.DAY; readonly key: string; readonly at: number }
  | { readonly kind: typeof CHAT_ROW.MESSAGE; readonly key: string; readonly line: ManagerChatLine }
  | {
      readonly kind: typeof CHAT_ROW.ANSWER;
      readonly key: string;
      readonly item: InboxItem;
      readonly message: InboxMessage;
    }
  | {
      readonly kind: typeof CHAT_ROW.RESOLVED;
      readonly key: string;
      readonly item: InboxItem;
      readonly resolve: ChatAskResolve;
    }
  | {
      readonly kind: typeof CHAT_ROW.QUIET;
      readonly key: string;
      readonly quiet: ChatAskQuiet;
    }
  | { readonly kind: typeof CHAT_ROW.RULE; readonly key: string; readonly count: number }
  | { readonly kind: typeof CHAT_ROW.GAP; readonly key: string; readonly gap: ThreadReadGap }
  | {
      readonly kind: typeof CHAT_ROW.SENDING;
      readonly key: string;
      readonly line: SentLine;
      readonly place: ChatRunPlace;
    }
  | {
      readonly kind: typeof CHAT_ROW.HELD;
      readonly key: string;
      readonly item: InboxItem;
      readonly held: HeldReply;
    };

const RUN_BREAKING: ReadonlySet<ChatRow["kind"]> = new Set([
  CHAT_ROW.ANSWER,
  CHAT_ROW.RESOLVED,
  CHAT_ROW.HELD,
]);

const NO_ROWS: readonly ChatRow[] = [];

const INTRO_KEY = "intro";

const RULE_KEY = "rule";

const TRAILING_ONLY_KEYS: readonly string[] = ["trailing"];

const CHAT_ROW_ESTIMATE_PX = 88;

function messageRowOf(line: ManagerChatLine): ChatRow {
  return { kind: CHAT_ROW.MESSAGE, key: line.message.clientKey, line };
}

function sendingRowsOf(
  sent: readonly SentLine[],
  places: ReadonlyMap<string, ChatRunPlace>,
): readonly ChatRow[] {
  return sent.map((line) => ({
    kind: CHAT_ROW.SENDING,
    key: line.clientKey,
    line,
    place: places.get(line.clientKey) ?? CHAT_RUN_ALONE,
  }));
}

function messageRowsOf(lines: readonly ManagerChatLine[], headed: Set<string>): readonly ChatRow[] {
  return lines.map((line) => {
    const opens = line.place.opens || headed.has(line.message.id);

    if (opens) headed.add(line.message.id);

    return messageRowOf(
      opens === line.place.opens ? line : { ...line, place: { ...line.place, opens } },
    );
  });
}

function gapRowOf(gap: ThreadReadGap): ChatRow {
  return { kind: CHAT_ROW.GAP, key: String(gap.below), gap };
}

function rowAt(row: ChatRow): number | undefined {
  if (row.kind === CHAT_ROW.MESSAGE) return row.line.message.createdAt;

  if (row.kind === CHAT_ROW.HELD) return row.held.reply.at;

  if (row.kind === CHAT_ROW.FOLD) return row.lines[0]?.message.createdAt;

  return row.kind === CHAT_ROW.SENDING ? row.line.sentAt : undefined;
}

function opened(row: ChatRow): ChatRow {
  if (row.kind === CHAT_ROW.MESSAGE && !row.line.place.opens) {
    return { ...row, line: { ...row.line, place: { ...row.line.place, opens: true } } };
  }

  if (row.kind === CHAT_ROW.SENDING && !row.place.opens) {
    return { ...row, place: { ...row.place, opens: true } };
  }

  return row;
}

function withDayRows(rows: readonly ChatRow[]): readonly ChatRow[] {
  let day: number | undefined;

  return rows.flatMap((row): readonly ChatRow[] => {
    const at = rowAt(row);

    if (at === undefined || (day !== undefined && sameDay(day, at))) return [row];
    day = at;

    return [{ kind: CHAT_ROW.DAY, key: dayText(at), at }, opened(row)];
  });
}

function chatRowsOf(
  lines: readonly ManagerChatLine[],
  headed: Set<string>,
  sent: readonly ChatRow[],
): readonly ChatRow[] {
  return [...messageRowsOf(lines, headed), ...sent];
}

function withResolvedFolds(
  rows: readonly ChatRow[],
  resolved: (line: ManagerChatLine) => boolean,
): readonly ChatRow[] {
  const laid: ChatRow[] = [];

  for (const row of rows) {
    const last = laid.at(-1);

    if (row.kind === CHAT_ROW.MESSAGE && resolved(row.line)) {
      if (last?.kind === CHAT_ROW.FOLD) {
        laid[laid.length - 1] = { ...last, lines: [...last.lines, row.line] };
      } else {
        laid.push({ kind: CHAT_ROW.FOLD, key: row.key, lines: [row.line] });
      }

      continue;
    }

    laid.push(last?.kind === CHAT_ROW.FOLD ? opened(row) : row);
  }

  return laid;
}

function ThreadGap({
  older,
  ask,
}: {
  older: ThreadOlder<ThreadOlderAsk>;
  ask: ThreadOlderAsk;
}): ReactNode {
  const standing = olderStanding(older, ask);

  return (
    <LogGap
      at={String(ask.before)}
      onRead={() => older.mutate(ask)}
      reading={standing === OLDER_READ.READING}
      failed={standing === OLDER_READ.FAILED}
      failedWith={older.failedWith}
      agentId={ask.agentId}
    />
  );
}

function rowKeysById(rows: readonly ChatRow[], but?: string): ReadonlyMap<string, string> {
  return new Map(
    rows.flatMap((row) =>
      row.kind === CHAT_ROW.FOLD
        ? row.lines.map((line) => [line.message.id, row.key] as const)
        : row.kind === CHAT_ROW.MESSAGE && row.line.message.id !== but
          ? [[row.line.message.id, row.key] as const]
          : [],
    ),
  );
}

function threadAsksOf(
  lines: readonly ManagerChatLine[],
  asks: ManagerAsks | undefined,
): readonly ChatThreadAsk<InboxItem>[] {
  return lines.flatMap((line) => {
    const item = asks?.byMessage.get(line.message.id);

    return item === undefined ? [] : [chatThreadAsk(item, item.thread ?? NO_INBOX_MESSAGES)];
  });
}

function heldRowsOf(
  threadAsks: readonly ChatThreadAsk<InboxItem>[],
  asks: ManagerAsks | undefined,
): readonly ChatRow[] {
  if (asks === undefined) return NO_ROWS;

  return threadAsks.flatMap(({ item }) =>
    heldRepliesOn(asks.inbox, item).map((held) => ({
      kind: CHAT_ROW.HELD,
      key: held.reply.key,
      item,
      held,
    })),
  );
}

function threadLineOf(row: ChatRow): readonly ThreadMediaLine[] {
  switch (row.kind) {
    case CHAT_ROW.MESSAGE:
      return [{ kind: CHAT_THREAD_LINE.CHAT, message: row.line.message }];
    case CHAT_ROW.ANSWER:
      return [{ kind: CHAT_THREAD_LINE.INBOX, item: row.item, message: row.message }];
    case CHAT_ROW.RESOLVED:
      return [{ kind: CHAT_THREAD_LINE.RESOLVED, item: row.item, resolve: row.resolve }];
    default:
      return [];
  }
}

function threadRowsOf(
  root: ManagerChatLine | SentLine,
  replies: readonly ManagerChatLine[],
  asks: ManagerAsks | undefined,
  sent: readonly ChatRow[],
  gaps: readonly ThreadReadGap[],
): readonly ChatRow[] {
  const landed = "message" in root ? root : undefined;
  const lines = landed === undefined ? replies : [landed, ...replies];
  const byId = new Map(lines.map((line) => [line.message.id, line] as const));

  const threadAsks = threadAsksOf(lines, asks);

  const threadLines = chatThreadLinesWithQuiet(
    lines.map((line) => line.message),
    threadAsks,
  ).filter((line) => line.kind !== CHAT_THREAD_LINE.INBOX || line.message.answers !== undefined);

  const laid = threadLines.flatMap((line, at): ChatRow[] => {
    if (line.kind === CHAT_THREAD_LINE.QUIET) {
      return [{ kind: CHAT_ROW.QUIET, key: line.key, quiet: line.quiet }];
    }

    if (line.kind === CHAT_THREAD_LINE.RESOLVED) {
      return [
        { kind: CHAT_ROW.RESOLVED, key: line.resolve.id, item: line.item, resolve: line.resolve },
      ];
    }

    if (line.kind === CHAT_THREAD_LINE.INBOX) {
      return [
        { kind: CHAT_ROW.ANSWER, key: line.message.id, item: line.item, message: line.message },
      ];
    }

    const held = byId.get(line.message.id);

    if (held === undefined || held === landed) return [];
    const chatLine = { ...held, ...chatLineAnswer(line) };

    const opens = chatLineOpens(line, threadLines[at - 1]);

    return [
      messageRowOf(opens ? { ...chatLine, place: { ...chatLine.place, opens: true } } : chatLine),
    ];
  });

  const unlanded = [...sent, ...heldRowsOf(threadAsks, asks)].toSorted(
    (one, other) => (rowAt(one) ?? 0) - (rowAt(other) ?? 0),
  );

  const going = unlanded.map((row, at) => {
    const before = at === 0 ? laid.at(-1) : unlanded[at - 1];

    return before !== undefined && RUN_BREAKING.has(before.kind) ? opened(row) : row;
  });

  const confirmedKeys = new Set(
    laid.flatMap((row) =>
      row.kind === CHAT_ROW.MESSAGE
        ? [
            row.line.message.id,
            ...(row.line.message.clientKey === "" ? [] : [row.line.message.clientKey]),
          ]
        : [],
    ),
  );

  const pendingCount = going.filter(
    (row) =>
      (row.kind === CHAT_ROW.HELD && row.held.sending) ||
      (row.kind === CHAT_ROW.SENDING &&
        row.line.state === SENT_LINE_STATE.PENDING &&
        !confirmedKeys.has(row.line.clientKey)),
  ).length;

  return [
    "message" in root
      ? messageRowOf(root)
      : { kind: CHAT_ROW.SENDING, key: root.clientKey, line: root, place: CHAT_RUN_ALONE },
    {
      kind: CHAT_ROW.RULE,
      key: RULE_KEY,
      count: laid.filter((row) => row.kind !== CHAT_ROW.QUIET).length + pendingCount,
    },
    ...withGapRows(laid, gaps),
    ...going,
  ];
}

function withGapRows(rows: readonly ChatRow[], gaps: readonly ThreadReadGap[]): readonly ChatRow[] {
  if (gaps.length === 0) return rows;
  const waiting = gaps.toSorted((one, other) => one.below - other.below);

  const laid = rows.flatMap((row): readonly ChatRow[] => {
    if (row.kind !== CHAT_ROW.MESSAGE) return [row];
    const under = waiting.filter((gap) => gap.below < row.line.message.seq);
    waiting.splice(0, under.length);

    return [...under.map(gapRowOf), row];
  });

  return [...laid, ...waiting.map(gapRowOf)];
}

function useChatRowClass(
  rows: readonly ChatRow[],
  newKey?: string | undefined,
): (index: number) => string {
  return useCallback(
    (index: number) => {
      if (index === 0) return LOG_ROW_CLASS;
      const row = rows[index];

      const continues =
        (row?.kind === CHAT_ROW.MESSAGE && !row.line.place.opens && row.key !== newKey) ||
        (row?.kind === CHAT_ROW.SENDING && !row.place.opens);

      return continues ? LOG_ROW_CLASS : `${LOG_ROW_CLASS} agent-log-row-next`;
    },
    [rows, newKey],
  );
}

function findRowOf(row: ChatRow): FindRow {
  if (
    row.kind === CHAT_ROW.RULE ||
    row.kind === CHAT_ROW.INTRO ||
    row.kind === CHAT_ROW.DAY ||
    row.kind === CHAT_ROW.GAP ||
    row.kind === CHAT_ROW.FOLD ||
    row.kind === CHAT_ROW.QUIET
  )
    return { key: row.key, words: "" };

  if (row.kind === CHAT_ROW.ANSWER) {
    const { answers } = row.message;

    const words =
      answers === undefined
        ? row.message.text
        : answerCopyWords(threadAnswered(row.item.thread ?? [], answers), row.message.text);

    return { key: row.key, words };
  }

  if (row.kind === CHAT_ROW.HELD) return { key: row.key, words: row.held.reply.text };

  if (row.kind === CHAT_ROW.RESOLVED) {
    return { key: row.key, words: row.resolve.note?.text ?? INBOX_EVENT_WORDS.RESOLVED };
  }

  return {
    key: row.key,
    words: row.kind === CHAT_ROW.MESSAGE ? row.line.message.text : row.line.text,
  };
}

function ownLastOf(rows: readonly ChatRow[], readerId: string | undefined): string | undefined {
  return rows.findLast(
    (row) =>
      row.kind === CHAT_ROW.SENDING ||
      row.kind === CHAT_ROW.HELD ||
      (row.kind === CHAT_ROW.MESSAGE &&
        readerId !== undefined &&
        row.line.message.authorUserId === readerId) ||
      (row.kind === CHAT_ROW.ANSWER &&
        readerId !== undefined &&
        row.message.member?.userId === readerId) ||
      (row.kind === CHAT_ROW.RESOLVED &&
        readerId !== undefined &&
        row.resolve.closer?.userId === readerId),
  )?.key;
}

function newKeyOf(
  rows: readonly ChatRow[],
  newAfter: number | undefined,
  readerId: string | undefined,
): string | undefined {
  if (newAfter === undefined) return undefined;

  return rows.find(
    (row) =>
      row.kind === CHAT_ROW.MESSAGE &&
      row.line.message.createdAt > newAfter &&
      (readerId === undefined || row.line.message.authorUserId !== readerId),
  )?.key;
}

const NO_FIND_ROWS: readonly FindRow[] = [];

const NONE_SENDING: readonly ManagerChatSending[] = [];

const NO_SCOPE: RefObject<HTMLElement | null> = { current: null };

const NONE_UNFOLDED: ReadonlySet<string> = new Set();

const NO_LINES: readonly ManagerChatLine[] = [];

const NO_INBOX_MESSAGES: readonly InboxMessage[] = [];

interface ManagerChatTabDoors {
  readonly agent: AgentSummary;
  readonly control: AgentsControl;
  readonly shown: boolean;
  readonly onOpenTarget?: DelegationDoors["onOpenTarget"];
  readonly cards?: DelegationDoors["cards"];
  readonly threads?: AgentThreads | undefined;
}

function useManagerChatBox({
  agent,
  control,
  shown,
  onOpenTarget,
  cards,
  thread,
}: {
  agent: AgentSummary;
  control: AgentsControl;
  shown: boolean;
  onOpenTarget: DelegationDoors["onOpenTarget"];
  cards: DelegationDoors["cards"];
  thread: string | undefined;
}) {
  const nameOf = useManagerNameOf();

  const transcript = useAgentTranscript({
    transcript: useMemo(() => ({ kind: TRANSCRIPT_KIND.AGENT, agentId: agent.id }), [agent.id]),
    shown,
  });

  const { pooled, pooledThread, chat, threadPage, older, threadOlder, threadOlderAsk } =
    useManagerChatReads(agent.id, true, thread);

  useThreadSuggestAsk(
    agent.id,
    thread,
    thread === undefined
      ? undefined
      : newestThreadMessage(thread, threadMessagesOf(threadPage), chat?.messages),
    shown,
  );

  const { mutateAsync: sendChat } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SEND));
  const { mutateAsync: unsendChat } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_UNSEND));

  const threadFailure: ChatReadFailure | undefined = pooledThread.failed
    ? { cause: undefined, retry: pooledThread.retry }
    : undefined;

  const failure: ChatReadFailure | undefined = pooled.failed
    ? { cause: undefined, retry: pooled.retry }
    : undefined;

  const sending =
    (thread === undefined ? chat?.sending : pooledThread.chat?.sending) ?? NONE_SENDING;

  const starter = teammateStarter(agent.startedBy, control.me);
  const approvals = useAgentApprovals({ agent, write: control.onAnswerApproval });

  const sentFiles = useRef<SentFiles>(new Map());
  const queryClient = useQueryClient();

  const keepFiles = (clientKey: string, message: Parameters<MessageSender>[1]) => {
    const { attachments, pictures } = message;

    if (attachments === undefined || attachments.length === 0) return;

    sentFiles.current.set(
      clientKey,
      attachments.map((file, index) => {
        const id = pictures?.[index];

        return {
          name: file.name,
          mediaType: file.mediaType,
          ...(id === undefined ? undefined : { id }),
        };
      }),
    );
  };

  const deckSent = useDeckSent();

  const send: MessageSender = useApprovingSend((agentId, message) => {
    keepFiles(message.clientKey, message);
    const settled = deckSent?.(undefined);

    return sendChat({
      agentId,
      text: message.text,
      clientKey: message.clientKey,
      ...(message.attachments === undefined ? undefined : { attachments: message.attachments }),
      ...(message.retry === undefined ? undefined : { retry: message.retry }),
      ...(thread === undefined ? undefined : { threadRoot: thread }),
      ...(message.showLinked === undefined ? undefined : { showLinked: message.showLinked }),
    } satisfies AgentChatSendParams)
      .then((answer): AgentActAnswer => {
        if (messageLinksIn(message.text).length > 0) {
          void queryClient.invalidateQueries({ queryKey: [QUERY_ROOT.MESSAGE_PREVIEW] });
        }

        if ("failure" in answer) return answer;
        const { agent: sent, txid, queued } = answer;

        return {
          agent: sent,
          ...(txid === undefined ? undefined : { txid }),
          ...(queued === undefined ? undefined : { queued: true as const }),
        };
      })
      .then(
        (answer) => {
          settled?.(!("failure" in answer));

          return answer;
        },
        (cause: unknown) => {
          settled?.(false);

          return Promise.reject(cause);
        },
      );
  }, approvals);

  const unsend: MessageUnsender = (agentId, clientKey) => unsendChat({ agentId, clientKey });
  const linked = useLinkedSendAsk({ kind: QUOTE_PLACE.CHAT, agentId: agent.id }, agent);

  const composer = useAgentComposer({
    agentId: agent.id,
    taskId: agent.taskId,
    thread,
    messages: transcript.messages,
    sending: useMemo(
      () =>
        sendingLinesOf(
          sending.filter((message) => message.threadRoot === thread),
          (message) => filesOf(queryClient, agent.id, sentFiles.current, message),
        ),
      [sending, queryClient, agent.id, thread],
    ),
    running: turnUnderWay(agent),
    send,
    unsend,
    starter,
    shown,
    linkAsk: linked.linkAsk,
  });

  const runtime = agent.runtime;

  const goalRunning = useMemo(
    () =>
      transcript.pages === 0
        ? undefined
        : goalRuns(transcript.messages, transcript.hasOlder, runtime),
    [transcript.pages, transcript.messages, transcript.hasOlder, runtime],
  );

  const box = useAgentBox({
    agentId: agent.id,
    agent,
    agents: control,
    goalRuns: goalRunning,
    reach: transcript.switchReach,
  });

  const pictures = useAgentPictureDoor(agent.id);
  const calls = useCallableAgents(control);
  const callRoute = useCallRoute(agent.id);
  const computerApps = useMemo(() => computerAppsOf(transcript.messages), [transcript.messages]);

  const ends = useAgentEndDoors({
    agent,
    control,
    composer,
    starter,
    onOpenTarget,
    shown,
  });

  const marks = useSentLineMarks(composer, ends.unarchive !== undefined);
  const { door: replyDoor, reply: replyThroughBox } = useBoxReplyDoor();

  const boxOpen = boxTakesWords({
    archived: ends.unarchive !== undefined,
    continued: ends.continuedNote !== undefined,
    closed: composer.closed,
  });

  const standing = tabTurnOf(agent, composer);
  const running = standing.working ? (standing.turnId ?? agent.turnId ?? undefined) : undefined;
  const name = nameOf(agent, control.models);

  const manager = useMemo(
    () => ({ agentId: agent.id, name, face: agent.face }),
    [agent.id, name, agent.face],
  );

  const view = useMemo(
    () =>
      managerChatView(
        withThreadReplies(chat?.messages, threadMessagesOf(threadPage)),
        transcript.messages,
        {
          running,
          sending,
          holdDocked: true,
        },
      ),
    [chat?.messages, threadPage, sending, transcript.messages, running],
  );

  const delegation = useMemo(
    () => ({ models: control.models, onOpenTarget, cards }),
    [control.models, onOpenTarget, cards],
  );

  const react = useChatReact(agent.id);
  const pin = useChatPin(agent.id);

  const editBox = useMemo(
    () => ({ agentId: agent.id, keywords: control.keywords, skills: control.readSkills }),
    [agent.id, control.keywords, control.readSkills],
  );

  const edit = useChatEdit(editBox);
  const deleteThread = useChatThreadDelete(agent.id);
  const resolved = useResolvedThreads(agent.id, control.me);
  const later = useMessageLaters();
  const made = useMessagesMade(agent.id);

  const doors: ChatDoors = useMemo(
    () => ({
      agentId: agent.id,
      manager,
      readerId: control.me,
      delegation,
      react,
      pin,
      edit,
      deleteThread,
      resolved,
      later,
      made,
      rollsUp: thread === undefined,
    }),
    [
      agent.id,
      manager,
      control.me,
      delegation,
      react,
      pin,
      edit,
      deleteThread,
      resolved,
      later,
      made,
      thread,
    ],
  );

  const wholeParts = useWholePartDoor(agent.id);

  const workOf = (line: ManagerChatLine): ReactNode | null =>
    line.work === undefined ? null : (
      <WholePartsProvider value={wholeParts}>
        <TurnWorkRows
          parts={view.work.get(line.work) ?? []}
          moving={false}
          delegation={delegation}
          reactions={transcript.reactions}
        />
      </WholePartsProvider>
    );

  const drawLine = (line: ManagerChatLine, drawn: ChatDoors): ReactNode =>
    line.message.authorKind === MANAGER_CHAT_AUTHOR.AGENT ? (
      <ManagerMessage
        line={line}
        doors={drawn}
        work={workOf(line)}
        setups={
          line.work === undefined ? null : (
            <SetupResultCards parts={view.work.get(line.work) ?? []} />
          )
        }
      />
    ) : (
      <PersonMessage line={line} doors={drawn} />
    );

  const dock = (wiring: {
    readonly approvalsWaiting: number;
    readonly queue: Parameters<typeof AgentComposerDock>[0]["queue"];
    readonly box: AgentBox;
    readonly transcript: Parameters<typeof AgentComposerDock>[0]["transcript"];
    readonly wording?: ComposerWords | undefined;
    readonly firstAsk?: string | undefined;
    readonly replyScope?: RefObject<HTMLElement | null> | undefined;
    readonly takesFocus?: boolean | undefined;
    readonly sendable?: boolean | undefined;
    readonly unpaid?: ConnectFailure | undefined;
    readonly takesDrops?: boolean | undefined;
    readonly suggestsIn?: string | undefined;
    readonly modelAsked?: number | undefined;
    readonly callable?: boolean | undefined;
  }) => (
    <>
      <AgentComposerDock
        agent={agent}
        box={wiring.box}
        composer={composer}
        transcript={wiring.transcript}
        approvalsWaiting={wiring.approvalsWaiting}
        onStop={() => control.onStop(agent.id)}
        onUnarchive={ends.unarchive}
        continuedNote={ends.continuedNote}
        keywords={control.keywords}
        skills={control.readSkills}
        closedRemedy={ends.closedRemedy}
        queue={wiring.queue}
        place={{ owner: undefined, route: callRoute, pictures, computerApps }}
        wording={wiring.wording}
        firstAsk={wiring.firstAsk}
        takesFocus={wiring.takesFocus}
        sendable={wiring.sendable}
        unpaid={wiring.unpaid}
        takesDrops={wiring.takesDrops}
        suggestsIn={wiring.suggestsIn}
        modelAsked={wiring.modelAsked}
        calls={wiring.callable === false ? undefined : calls}
        replyDoor={wiring.replyScope === undefined ? undefined : replyDoor}
      />
      {wiring.replyScope === undefined || ends.continuedNote !== undefined ? null : (
        <ReplyToSelection scope={wiring.replyScope} onReply={replyThroughBox} />
      )}
      {linked.dialog}
    </>
  );

  return {
    transcript,
    sending,
    failure,
    threadPage,
    threadFailure,
    threadOlder,
    threadOlderAsk,
    chat,
    older,
    starter,
    approvals,
    composer,
    box,
    pictures,
    callRoute,
    ends,
    marks,
    boxOpen,
    standing,
    manager,
    name,
    view,
    delegation,
    doors,
    drawLine,
    dock,
  };
}

function useManagerTurnLine(
  agent: AgentSummary,
  {
    standing,
    name,
    view,
    delegation,
    transcript,
    approvals,
    starter,
  }: Pick<
    ReturnType<typeof useManagerChatBox>,
    "standing" | "name" | "view" | "delegation" | "transcript" | "approvals" | "starter"
  >,
): ReactNode | undefined {
  const toggle = useLiveWorkToggle(
    standing.working ? (standing.turnId ?? agent.turnId ?? undefined) : undefined,
  );

  const wholeParts = useWholePartDoor(agent.id);
  const bootLine = bootLineOf(transcript.boot, undefined);

  if (bootLine !== undefined) {
    return (
      <AgentBootLine
        line={bootLine}
        machine={agent.machine ?? AGENT_MACHINE.VERCEL}
        host={agent.mac}
        retry={starter === undefined ? agent.id : undefined}
      />
    );
  }

  const phase =
    standing.phase === WORKING_PHASE.STARTING || standing.phase === WORKING_PHASE.WORKING
      ? undefined
      : workingLineWords(standing.phase);

  const paused = standing.heldForDevice || standing.usageHold !== undefined;

  const line = managerWorkingLine(view, {
    working: standing.working && (!paused || view.live.length > 0),
    name,
    waiting: approvals.waiting,
    phase,
  });

  return line === undefined ? undefined : (
    <ChatWorkingLine
      line={line}
      paused={paused}
      face={agent.face}
      toggle={toggle}
      work={() => (
        <WholePartsProvider value={wholeParts}>
          <TurnWorkRows
            parts={view.live}
            moving={!paused}
            delegation={delegation}
            reactions={transcript.reactions}
          />
        </WholePartsProvider>
      )}
    />
  );
}

export function ManagerChatTab(
  props: ComponentProps<typeof ManagerChatTabBody>,
): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={CHAT_SURFACES}>
      <ManagerChatTabBody {...props} />
    </PlaceholderScope>
  );
}

const NO_JOBS: readonly string[] = [];

const NONE_HIRED: readonly Hired[] = [];

function ManagerChatTabBody({
  agent,
  control,
  shown,
  onOpenTarget,
  cards,
  threads,
}: ManagerChatTabDoors): ReactNode {
  const chatBox = useManagerChatBox({
    agent,
    control,
    shown,
    onOpenTarget,
    cards,
    thread: undefined,
  });

  const { transcript, failure, chat, older, starter, approvals } = chatBox;
  const { composer, box, pictures } = chatBox;

  useMessagesOpenSpan({
    shown,
    subject: agent.id,
    kind: SURFACE_KIND.CHAT,
    heldSome: chat !== undefined,
    heldNewest: chat !== undefined,
    rows: chat?.messages.length ?? 0,
  });
  const { ends, marks, standing, name, view, drawLine, callRoute } = chatBox;
  const { members, former } = useMemberDirectory();
  const macOwner = useKept(macOwnerOf(agent.startedBy, members, control.me, former), sameFields);
  const [appsRoom, setAppsRoom] = useState(0);
  const [chipsRoom, setChipsRoom] = useState(0);
  const [modelAsked, setModelAsked] = useState(0);

  const dockLines = useMemo(
    () =>
      agentLines(
        transcript.messages,
        composer.sent.filter((line) => line.state === SENT_LINE_STATE.PENDING),
      ),
    [transcript.messages, composer.sent],
  );

  const appsDocked = useAppsDocked(dockLines, standing.working);

  const turnLine = useManagerTurnLine(agent, chatBox);

  const { mutate: readOlder, isPending: olderOut, variables: olderAsked } = older;

  const list = useRef<HTMLDivElement>(null);
  const rowsHandle = useRef<VirtualRowsHandle>(null);
  const { newAfter, newOverOwn, unread, markUnread } = useManagerChatLooks(agent.id, agent);

  const { endPress, continued, continuable } = ends;

  const opener = useThreadDoors();

  const openRoot =
    opener === undefined ? undefined : (root: string) => opener.onOpen({ agentId: agent.id, root });

  const live = useMemo(() => newestChatPage(chat?.messages), [chat?.messages]);
  const place = useChatPlace();

  const sendingByRoot = useMemo(() => {
    const byRoot = new Map<string, PendingThreadReply[]>();

    for (const message of chatBox.sending) {
      if (message.threadRoot === undefined || message.refused !== undefined) continue;
      const sentBy = message.sentBy ?? control.me;

      const item: PendingThreadReply = {
        clientKey: message.clientKey,
        sentAt: message.sentAt,
        ...(sentBy === undefined ? undefined : { sentBy }),
      };

      const held = byRoot.get(message.threadRoot);

      if (held === undefined) byRoot.set(message.threadRoot, [item]);
      else held.push(item);
    }

    return byRoot;
  }, [chatBox.sending, control.me]);

  const doors = useMemo(
    () =>
      opener === undefined
        ? { ...chatBox.doors, markUnread }
        : {
            ...chatBox.doors,
            markUnread,
            thread: {
              replies: view.threads,
              sending: sendingByRoot,
              open: opener.open,
              onOpen: (root: string) => opener.onOpen({ agentId: agent.id, root }),
              live,
            },
          },
    [chatBox.doors, view.threads, sendingByRoot, opener, markUnread, live, agent.id],
  );

  const ended =
    transcript.pages === 0 || standing.working || bootHolds(transcript.boot?.phase)
      ? undefined
      : continuedEndLine(
          endLineParts(
            standing.status,
            standing.failure,
            starter,
            continuable,
            transcript.hostLost,
            undefined,
            transcript.hostAsleep,
            agent.runtime,
          ),
          continued,
        );

  const before = chat?.before;

  const olderFailed =
    olderStanding(older, before === undefined ? undefined : { agentId: agent.id, before }) ===
    OLDER_READ.FAILED;

  const onOlder = before === undefined ? undefined : () => readOlder({ agentId: agent.id, before });

  const claimed = useRef<{ readonly agentId: string; readonly before: number } | undefined>(
    undefined,
  );

  const agentId = agent.id;
  const olderHeld = before === undefined || olderAsked?.before === before;

  const onNearTop = useMemo(
    () =>
      before === undefined || olderHeld
        ? undefined
        : () => {
            if (claimed.current?.agentId === agentId && claimed.current.before === before) return;
            claimed.current = { agentId, before };
            readOlder({ agentId, before });
          },
    [agentId, before, olderHeld, readOlder],
  );

  const chief = isOwnChiefOfStaff(agent, control.me);
  const chiefBox = useChiefBox(agent, control.models, control.modelsFailed);
  const boxRef = useRef<HTMLDivElement>(null);
  useChiefComposerAsks(boxRef, chief && shown);
  const phone = usePhoneRoom();

  const headed = useRef(new Set<string>());
  const heldThreads = useReaderThreads(control.me);
  const readerThreads = heldValue(heldThreads)?.threads;
  const threadsUnread = heldThreads.standing === HELD_STANDING.NEVER;

  const fresh = (threads: number | undefined): boolean =>
    chiefChatFresh(
      view.messages,
      chatBox.sending.filter((message) => message.refused === undefined).length,
      threads,
    );

  const threadCount = readerThreads?.filter((thread) => thread.agentId === agent.id).length;
  const written = !fresh(threadCount);

  const demo = useAppStateSlice(selectDemoRun) === true;
  const empty = !written && view.messages.length === 0;

  const start = useChiefStart(
    agent,
    control.models,
    control.modelsFailed,
    written,
    empty,
    chief && !demo,
  );

  const teamHire = useTeamHire(agent.id, control);
  const hired = written ? NONE_HIRED : teamHire.hired;

  const hiring =
    !written && (teamHire.hiring || (hired.length === 0 && start.shown === CHIEF_START_SHOWN.HIRE));

  const setup = !demo && (hired.length > 0 || start.shown !== CHIEF_START_SHOWN.NONE);

  const roleJobs = chief || demo || written ? NO_JOBS : firstJobsOf(agent.title);
  const firstJobs = before !== undefined || chat === undefined ? NO_JOBS : roleJobs;

  const drafts = useDraftWriter();
  const [jobsPicked, setJobsPicked] = useState(0);

  const pickJob = (job: string) => {
    drafts.update(agentDraftPlace(agent.taskId ?? null, agent.id, undefined), (was) => ({
      ...was,
      text: job,
    }));
    setJobsPicked((was) => was + 1);
  };

  useEffect(() => {
    if (jobsPicked === 0) return;
    const field = boxRef.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);

    if (field === null || field === undefined) return;
    field.focus();
    caretAtEnd(field);
  }, [jobsPicked]);

  const readingStart =
    chief &&
    !demo &&
    before === undefined &&
    (threadsUnread || start.reading) &&
    fresh(threadCount ?? 0);

  const seeksStart =
    (chief || roleJobs.length > 0) && shown && !written && !olderFailed && !olderOut;

  useEffect(() => {
    if (seeksStart) onNearTop?.();
  }, [seeksStart, onNearTop]);

  const laidRows = useMemo(
    () => chatRowsOf(view.top, headed.current, sendingRowsOf(composer.sent, view.sending.channel)),
    [view.top, composer.sent, view.sending],
  );

  const finding = useFindOpen();
  const { resolved } = chatBox.doors;

  const standingOf = useCallback(
    ({ message }: ManagerChatLine) => threadStandingOf(message, view.threads.get(message.id)),
    [view.threads],
  );

  const rows = useMemo(() => {
    const folded =
      finding || opener === undefined || resolved === undefined
        ? laidRows
        : withResolvedFolds(laidRows, (line) => resolved.holds(line.message.id, standingOf(line)));

    const intro =
      before === undefined ? [{ kind: CHAT_ROW.INTRO, key: INTRO_KEY } as const] : NO_ROWS;

    return [...intro, ...withDayRows(folded)];
  }, [before, laidRows, finding, opener, resolved, standingOf]);

  const keys = useMemo(() => rows.map((row) => row.key), [rows]);
  const ownLast = ownLastOf(laidRows, control.me);
  const newKey = newKeyOf(rows, newAfter, newOverOwn ? undefined : control.me);
  const findRows = useMemo(() => (finding ? rows.map(findRowOf) : NO_FIND_ROWS), [finding, rows]);
  useVirtualFind({ root: list, rows: findRows, handle: rowsHandle, findable: keys.length > 0 });
  const rowClassOf = useChatRowClass(rows, newKey);
  const asks = useTurnAsks(approvals.asks, standing.working);

  const asked = useMessageAsked(agent.id);

  const sought = asked?.messageId;
  useRevealedAskRead(sought, shown);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(NONE_UNFOLDED);
  const [unfoldedFor, setUnfoldedFor] = useState<number | undefined>(undefined);
  const [foldedFor, setFoldedFor] = useState(resolved?.marks);

  if (foldedFor !== resolved?.marks) {
    setFoldedFor(resolved?.marks);

    if (resolvedSince(foldedFor, resolved?.marks)) setUnfolded(NONE_UNFOLDED);
  }

  if (asked !== undefined && asked.ask !== unfoldedFor) {
    setUnfoldedFor(asked.ask);
    setUnfolded((was) => new Set([...was, asked.messageId]));
  }

  const unplaced =
    sought !== undefined &&
    chatMessageLanding(view, sought, (id) => threadRootOf(readerThreads, agent.id, id)).kind ===
      CHAT_LANDING.UNREAD;

  const soughtRead = useSoughtThread(agent.id, unplaced ? sought : undefined);
  const soughtRoot = unplaced ? rootOfThreadRead(heldValue(soughtRead)) : undefined;

  const rootOf = useCallback(
    (messageId: string) =>
      threadRootOf(readerThreads, agent.id, messageId) ??
      (messageId === sought && soughtRoot !== sought ? soughtRoot : undefined),
    [readerThreads, agent.id, sought, soughtRoot],
  );

  const soughtGone = unplaced && heldValue(soughtRead) !== undefined && soughtRoot === undefined;

  const soughtUnknown = unplaced && soughtRead.standing === HELD_STANDING.NEVER_FAILED;

  const seeksInChat = !unplaced || soughtRoot === sought || soughtUnknown;

  const askedLanding =
    asked?.thread === true ? chatMessageLanding(view, asked.messageId, rootOf) : undefined;

  const askedRoot =
    askedLanding?.kind === CHAT_LANDING.THREAD
      ? askedLanding.root
      : askedLanding?.kind === CHAT_LANDING.CHAT
        ? asked?.messageId
        : askedLanding?.kind === CHAT_LANDING.UNREAD
          ? soughtRoot
          : undefined;

  const revealThread = (root: string) => {
    setUnfolded((was) => new Set([...was, root]));
    openRoot?.(root);
  };

  const openAsked = useSteadyDoor(revealThread);
  useEffect(() => {
    if (askedRoot !== undefined) openAsked(askedRoot);
  }, [asked?.ask, askedRoot, openAsked]);

  const toast = useToast();
  const rowKeys = useMemo(() => rowKeysById(rows), [rows]);

  useMessageReveal({
    agentId: agent.id,
    shown,
    caughtUp: chat !== undefined,
    whole: soughtGone || (before === undefined && (!unplaced || soughtUnknown)),
    olderFailed,
    loadOlder: () => (seeksInChat ? onNearTop?.() : undefined),
    pages: chat?.messages.length ?? 0,
    settled: true,
    drawn: (messageId) => {
      const landing = chatMessageLanding(view, messageId, rootOf).kind;

      return (
        landing === CHAT_LANDING.CHAT || (landing === CHAT_LANDING.THREAD && opener !== undefined)
      );
    },
    bringIn: (messageId, then) => {
      const landing = chatMessageLanding(view, messageId, rootOf);
      const key = rowKeys.get(messageId);

      if (landing.kind === CHAT_LANDING.CHAT && key !== undefined) {
        return rowsHandle.current?.bringIn(key, then) ?? false;
      }

      if (landing.kind !== CHAT_LANDING.THREAD || openRoot === undefined) return false;
      revealThread(landing.root);

      return true;
    },
    gone: () =>
      toast({
        words: CHAT_MESSAGE_GONE,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.MESSAGE_REVEAL,
          cause: FAILURE_CONDITION.GONE,
          about: { agentId: agent.id },
          refused: true,
        },
      }),
  });

  const trailing =
    turnLine === undefined &&
    asks.length === 0 &&
    ended === undefined &&
    firstJobs.length === 0 ? null : (
      <>
        {asks.length === 0 ? null : (
          <ApprovalsProvider asks={asks}>
            <div className="agent-loose-approvals flex flex-col">
              {asks.map((ask) => (
                <ToolCallView key={ask.approval.id} part={heldCallPart(ask)} />
              ))}
            </div>
          </ApprovalsProvider>
        )}
        {turnLine}
        {ended === undefined ? null : (
          <div className="agent-end flex flex-col items-start gap-control-gap">
            {ended === undefined ? null : (
              <AgentEndRow
                ended={ended}
                endReason={endLineReason(standing.failure, starter)}
                keyProvider={providerOf(agent.model)}
                onOpenApiKeys={
                  control.onOpenApiKeys === undefined
                    ? undefined
                    : () => control.onOpenApiKeys?.(providerOf(agent.model))
                }
                about={{ agentId: agent.id, taskId: agent.taskId ?? undefined }}
                press={endPress}
              />
            )}
          </div>
        )}
        {firstJobs.length === 0 ? null : <FirstJobs jobs={firstJobs} onPick={pickJob} />}
      </>
    );

  const drawFold = (lines: readonly ManagerChatLine[]): ReactNode => {
    const ids = lines.map((line) => line.message.id);
    const unfoldedNow = ids.some((id) => unfolded.has(id));

    return (
      <>
        {lines.length === 1 ? null : (
          <ResolvedThreadsFold
            count={lines.length}
            open={unfoldedNow}
            onToggle={() =>
              setUnfolded((was) => {
                const others = [...was].filter((id) => !ids.includes(id));

                return new Set(unfoldedNow ? others : [...others, ...ids]);
              })
            }
          />
        )}
        {lines.length > 1 && !unfoldedNow
          ? null
          : lines.map((line) => (
              <ResolvedThreadRow
                key={line.message.id}
                line={line}
                count={standingOf(line).count}
                managerName={name}
                asks={chat?.asks}
                grouped={lines.length > 1}
                open={opener?.open === line.message.id}
                onOpen={() => openRoot?.(line.message.id)}
                onReopen={() => resolved?.reopen(line.message.id)}
              />
            ))}
      </>
    );
  };

  const drawRow = (row: ChatRow): ReactNode => {
    if (row.kind === CHAT_ROW.INTRO) {
      return (
        <ManagerChatIntro
          name={name}
          face={agent.face}
          chief={chief}
          hiring={setup && hiring}
          setup={
            setup ? (
              <ChiefStartCard
                agentId={agent.id}
                taskId={agent.taskId ?? null}
                start={start}
                hire={teamHire}
                hiring={hiring}
                hired={hired}
                suggest={chiefBox.sendable ? composer.sendWords : undefined}
              />
            ) : undefined
          }
        />
      );
    }

    if (row.kind === CHAT_ROW.DAY) return <ChatDayRule at={row.at} />;

    if (row.kind === CHAT_ROW.SENDING) {
      return <SendingLine line={row.line} place={row.place} readerId={control.me} doors={doors} />;
    }

    if (row.kind === CHAT_ROW.FOLD) return drawFold(row.lines);

    if (row.kind === CHAT_ROW.RULE) return <ThreadRule count={row.count} />;

    if (
      row.kind === CHAT_ROW.ANSWER ||
      row.kind === CHAT_ROW.RESOLVED ||
      row.kind === CHAT_ROW.QUIET ||
      row.kind === CHAT_ROW.HELD ||
      row.kind === CHAT_ROW.GAP
    )
      return null;

    return row.key === newKey ? (
      <>
        <NewMessagesRule standing={newMessagesStandingOf(unread)} />
        {drawLine({ ...row.line, place: { ...row.line.place, opens: true } }, doors)}
      </>
    ) : (
      drawLine(row.line, doors)
    );
  };

  const log = (() => {
    if (failure !== undefined) {
      return (
        <TranscriptReadFailed
          failedWith={failure.cause}
          agentId={agent.id}
          onRetry={failure.retry}
          centered
        />
      );
    }

    if (chat === undefined || readingStart) return <ManagerChatSkeleton />;

    return (
      <Conversation
        list={list}
        onNearTop={onNearTop}
        older={before !== undefined}
        place={place}
        overEnd={appsRoom + chipsRoom}
      >
        {olderFailed && onOlder !== undefined ? (
          <OlderReadFailed failedWith={older.failedWith} agentId={agent.id} onRetry={onOlder} />
        ) : null}
        <ConversationContent
          align={CONVERSATION_ALIGN.END}
          scrollSurface={SCROLL_SURFACE.MANAGER_CHAT}
        >
          <ConversationRows
            keys={rows.length === 0 && trailing !== null ? TRAILING_ONLY_KEYS : keys}
            lines={keys}
            estimate={CHAT_ROW_ESTIMATE_PX}
            gap={0}
            rowClassName={rowClassOf}
            handle={rowsHandle}
            ownLast={ownLast}
          >
            {(at) => {
              const row = rows[at];

              if (row === undefined) return rows.length === 0 ? trailing : null;

              return (
                <>
                  {drawRow(row)}
                  {at === rows.length - 1 ? trailing : null}
                </>
              );
            }}
          </ConversationRows>
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    );
  })();

  return (
    <AgentTabFrame label={name} drops chips={chipsRoom > 0}>
      <AgentPicturesProvider value={pictures}>
        <TranscriptAgent value={agent.id}>
          <UndeliveredLines value={marks}>
            {log}
            <AgentTabFoot chipsRoom={chipsRoom}>
              {phone ? (
                <PhoneDock
                  approvals={{
                    waiting: approvals.waiting,
                    onShow: () =>
                      showWaitingCall({
                        asks: approvals.asks,
                        log: list.current,
                        rows: rowsHandle.current,
                      }),
                  }}
                  threads={threads}
                  onRoom={setChipsRoom}
                />
              ) : (
                <ThreadsDock threads={threads} />
              )}
              <CallPlaceProvider owner={macOwner} route={callRoute}>
                <ComputerDock agentId={agent.id} inUse={appsDocked} onRoom={setAppsRoom} />
              </CallPlaceProvider>
              {chief ? <ChiefModelsUnread box={chiefBox} read={control.readModels} /> : null}
              {standing.heldForDevice ? (
                <DeviceHoldDock mac={agent.mac} onCancel={() => control.onStop(agent.id)} />
              ) : null}
              {standing.usageHold === undefined ? null : (
                <UsageHoldDock
                  hold={standing.usageHold}
                  harness={usagePayingHarness(transcript.payer, agent)}
                  subscriptionId={transcript.payerSubscriptionId}
                  own={starter === undefined}
                  onSwitchModel={
                    box.model === undefined ? undefined : () => setModelAsked((was) => was + 1)
                  }
                  onOpenPlans={control.onOpenApiKeys}
                />
              )}
              <div className="manager-chat-box contents" ref={boxRef}>
                {chatBox.dock({
                  box,
                  approvalsWaiting: approvals.waiting,
                  transcript,
                  queue: undefined,
                  firstAsk: managerAsk(name),
                  sendable: !chief || chiefBox.sendable,
                  unpaid: chief ? chiefBox.unpaid : undefined,
                  takesFocus: !(chief && phone),
                  takesDrops: true,
                  modelAsked,
                })}
              </div>
            </AgentTabFoot>
          </UndeliveredLines>
        </TranscriptAgent>
      </AgentPicturesProvider>
    </AgentTabFrame>
  );
}

const NOT_IN_THREADS = { mark: { unread: false, readThrough: null }, replies: [] } as const;

export interface ThreadOpening {
  readonly mark: NewLineMark;
  readonly taken: () => void;
}

interface ThreadNewLooking {
  readonly agentId: string;
  readonly root: string;
  readonly readerId: string | undefined;
  readonly shown: boolean;
  readonly settled: boolean;
  readonly rootLine: ManagerChatLine | undefined;
  readonly replies: readonly ManagerChatLine[];
  readonly opened: ThreadOpening | undefined;
}

interface ThreadNewLine {
  readonly id: string | undefined;
  readonly unread: boolean;
  readonly markedFrom: (sentAt: number) => () => void;
}

function useThreadNewLine({
  agentId,
  root,
  readerId,
  shown,
  settled,
  rootLine,
  replies,
  opened,
}: ThreadNewLooking): ThreadNewLine {
  const read = useReaderThreads(readerId);
  const thread = threadIn(heldValue(read), agentId, root);
  const whole = read.standing === HELD_STANDING.LIVE;

  const held = useMemo(() => {
    if (thread === undefined) return whole ? NOT_IN_THREADS : undefined;

    return {
      mark: { unread: thread.unread, readThrough: thread.readThrough },
      replies: [...thread.askedEarlier, ...thread.replies],
    };
  }, [thread, whole]);

  const [stay, setStay] = useState(() => ({ shown, holds: newLineHolds(), opened: opened?.mark }));

  if (stay.shown !== shown) setStay({ shown, holds: newLineHolds(), opened: undefined });

  const takenOpening = opened?.taken;
  useEffect(() => {
    takenOpening?.();
  }, [takenOpening]);

  const lines = replies.map((reply) => threadLineMessage(reply.message, readerId));
  const mark = stay.opened ?? held?.mark;

  const delivered = (held?.replies ?? NOT_IN_THREADS.replies).map((reply) =>
    threadLineMessage(reply, readerId),
  );

  const line = stay.holds.line(
    root,
    shown && settled && rootLine !== undefined && mark !== undefined,
    mark === undefined ? null : paneNewLineOf([lines, delivered], mark),
    wroteThroughOf([...lines, ...delivered]),
  );

  const at = newLineAt(lines, line);

  const markedFrom = (sentAt: number) => {
    const before = stay;
    const marked = { unread: true, readThrough: unreadThroughOf(sentAt) };
    const holds = newLineHolds();
    holds.move(root, paneNewLineOf([lines, delivered], marked));
    setStay((standing) => ({ ...standing, holds, opened: marked }));

    return () => setStay((standing) => (standing.holds === holds ? before : standing));
  };

  return {
    id: at === undefined ? undefined : replies[at]?.message.id,
    unread: held?.mark.unread ?? false,
    markedFrom,
  };
}

const THREAD_GONE_WORDS = THREAD_WORDS.GONE;

const THREAD_BOX_WORDS: ComposerWords = {
  placeholder: THREAD_WORDS.BOX,
  label: THREAD_WORDS.BOX,
  send: BUTTON.SEND,
};

export function ManagerThreadTab(
  props: ComponentProps<typeof ManagerThreadTabBody>,
): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={THREAD_SURFACES}>
      <ManagerThreadTabBody {...props} />
    </PlaceholderScope>
  );
}

function ManagerThreadTabBody({
  agent,
  control,
  shown,
  root,
  onOpenTarget,
  cards,
  onGone,
  place,
  opened,
  chatBeside,
  takesFocus = true,
}: Omit<ManagerChatTabDoors, "threads"> & {
  root: string;
  chatBeside: boolean;
  opened?: ThreadOpening | undefined;
  onGone?: (() => void) | undefined;
  place?: ConversationPlace | undefined;
  takesFocus?: boolean | undefined;
}): ReactNode {
  const chatBox = useManagerChatBox({ agent, control, shown, onOpenTarget, cards, thread: root });
  const { failure, threadPage, threadFailure, chat } = chatBox;
  const { threadOlder, threadOlderAsk } = chatBox;
  const { composer, box, pictures, marks, view, drawLine, doors } = chatBox;
  const turnLine = useManagerTurnLine(agent, chatBox);

  useMessagesOpenSpan({
    shown,
    subject: root,
    kind: SURFACE_KIND.THREAD,
    heldSome: threadPage !== undefined,
    heldNewest: threadPage !== undefined,
    rows: threadPage?.messages.length ?? 0,
  });

  const list = useRef<HTMLDivElement>(null);
  const rowsHandle = useRef<VirtualRowsHandle>(null);
  const [askAt, setAskAt] = useState<HTMLElement | null>(null);
  const chatAsks = useChatAsks();
  const threadAsks = threadPage?.asks;

  const asks = useMemo(
    () => withThreadAsks(chatAsks, threadAsks, agent.id),
    [chatAsks, threadAsks, agent.id],
  );

  const rootLine = view.top.find(
    (line) => line.message.id === root && line.message.threadRoot === null,
  );

  const rootSending = useMemo(() => rootSendingOf(chat?.sending, root), [chat?.sending, root]);

  const thread = threadPage;
  const older = olderStanding(threadOlder, threadOlderAsk);

  const selectSlice = useMemo(
    () => selectMessageSlice({ agentId: agent.id, root }),
    [agent.id, root],
  );

  const syncing = useAppStateSlice(selectSlice)?.backfilling === true;
  const confirmed = thread !== undefined && !syncing;
  const holdsReplies = thread !== undefined && thread.messages.length > 0;

  const chatHoldsThread =
    rootSending !== undefined ||
    (view.threads.get(root)?.length ?? 0) > 0 ||
    rootLine?.message.thread?.count === 0;

  const rootDrawn = rootLine !== undefined || rootSending !== undefined;
  const ready = confirmed || (threadFailure !== undefined && rootDrawn && chatHoldsThread);

  const gone = chat !== undefined && ready && !rootDrawn;
  useEffect(() => {
    if (gone) onGone?.();
  }, [gone]);

  const gaps = useMemo(() => threadGapsOf(thread, rootLine?.message.seq), [thread, rootLine]);

  const rows = useMemo(() => {
    const top = rootLine === undefined ? rootSending : { ...rootLine, place: CHAT_RUN_ALONE };

    return top === undefined
      ? NO_ROWS
      : threadRowsOf(
          top,
          view.threads.get(root) ?? NO_LINES,
          asks,
          sendingRowsOf(composer.sent, view.sending.channel),
          gaps,
        );
  }, [rootLine, rootSending, view.threads, root, asks, composer.sent, view.sending, gaps]);

  const keys = useMemo(() => rows.map((row) => row.key), [rows]);
  const replies = view.threads.get(root);
  useManagerThreadLooks({
    agentId: agent.id,
    root,
    readerId: control.me,
    shown: shown && ready && rootLine !== undefined,
    newestAt: replies?.at(-1)?.message.createdAt ?? rootLine?.message.createdAt,
  });

  const threadIds = useMemo(
    () => [root, ...(replies ?? NO_LINES).map((line) => line.message.id)],
    [root, replies],
  );

  const {
    id: newId,
    unread,
    markedFrom,
  } = useThreadNewLine({
    agentId: agent.id,
    root,
    readerId: control.me,
    shown,
    settled: ready,
    rootLine,
    replies: replies ?? NO_LINES,
    opened,
  });

  const markThreadUnread = useManagerThreadMarkUnread(agent.id, root);

  const threadDoors: ChatDoors = {
    ...doors,
    markUnread: (message) => markThreadUnread(message, markedFrom(message.createdAt)),
  };

  const newKey =
    newId === undefined
      ? undefined
      : rows.find((row) => row.kind === CHAT_ROW.MESSAGE && row.line.message.id === newId)?.key;

  const ownLast = ownLastOf(rows, control.me);
  const finding = useFindOpen();
  const findRows = useMemo(() => (finding ? rows.map(findRowOf) : NO_FIND_ROWS), [finding, rows]);
  useVirtualFind({ root: list, rows: findRows, handle: rowsHandle, findable: keys.length > 0 });
  const rowClassOf = useChatRowClass(rows, newKey);

  const replyKeys = useMemo(() => rowKeysById(rows, root), [rows, root]);

  useMessageReveal({
    agentId: agent.id,
    shown,
    caughtUp: rootLine !== undefined && ready,
    whole: threadOlderAsk === undefined,
    olderFailed: older === OLDER_READ.FAILED,
    loadOlder: () => {
      if (threadOlderAsk === undefined || older === OLDER_READ.READING) return;
      threadOlder.mutate(threadOlderAsk);
    },
    pages: thread?.messages.length ?? 0,
    settled: false,
    drawn: (messageId) => replyKeys.has(messageId),
    bringIn: (messageId, then) => {
      const key = replyKeys.get(messageId);

      return key !== undefined && (rowsHandle.current?.bringIn(key, then) ?? false);
    },
  });

  const reader = useReaderAuthor(control.me);

  const drawRow = (row: ChatRow): ReactNode => {
    if (row.kind === CHAT_ROW.SENDING) {
      return <SendingLine line={row.line} place={row.place} readerId={control.me} />;
    }

    if (row.kind === CHAT_ROW.HELD) {
      return asks === undefined ? null : (
        <InboxPictures itemId={row.item.id} control={asks.inbox.images}>
          <HeldReplyMessage held={row.held} item={row.item} inbox={asks.inbox} author={reader} />
        </InboxPictures>
      );
    }

    if (row.kind === CHAT_ROW.RULE)
      return <ThreadAskRule agentId={agent.id} count={row.count} messages={threadIds} />;

    if (row.kind === CHAT_ROW.INTRO || row.kind === CHAT_ROW.DAY || row.kind === CHAT_ROW.FOLD)
      return null;

    if (row.kind === CHAT_ROW.GAP)
      return (
        <ThreadGap older={threadOlder} ask={{ agentId: agent.id, root, before: row.gap.above }} />
      );

    if (row.kind === CHAT_ROW.ANSWER) {
      return asks === undefined ? null : (
        <PooledAskAnswer
          item={row.item}
          message={row.message}
          images={asks.inbox.images}
          onView={undefined}
          agent={doors.manager}
        />
      );
    }

    if (row.kind === CHAT_ROW.RESOLVED) {
      return asks === undefined ? null : (
        <PooledAskResolved
          item={row.item}
          resolve={row.resolve}
          images={asks.inbox.images}
          agent={doors.manager}
        />
      );
    }

    if (row.kind === CHAT_ROW.QUIET) {
      return (
        <AskQuietMessage
          quiet={row.quiet}
          avatar={<ManagerAvatar manager={doors.manager} />}
          name={<ManagerName manager={doors.manager} />}
        />
      );
    }

    return row.key === newKey ? (
      <>
        <NewMessagesRule standing={newMessagesStandingOf(unread)} />
        {drawLine({ ...row.line, place: { ...row.line.place, opens: true } }, threadDoors)}
      </>
    ) : (
      drawLine(row.line, threadDoors)
    );
  };

  const logDrawn = rootDrawn && (ready || threadFailure === undefined);

  const repliesLoading =
    !ready &&
    !holdsReplies &&
    threadFailure === undefined &&
    (rootLine?.message.thread?.count ?? 0) > 0;

  const trailing = (
    <>
      {repliesLoading ? (
        <div className="flex justify-center py-ui-8">
          <Spinner label={THREAD_WORDS.READING} />
        </div>
      ) : null}
      {chatBeside ? null : turnLine}
    </>
  );

  const askScope = logDrawn ? list : NO_SCOPE;

  const threadMedia = () => chatThreadMedia(rows.flatMap(threadLineOf), pictures, asks);

  const log =
    failure !== undefined ? (
      <TranscriptReadFailed
        failedWith={failure.cause}
        agentId={agent.id}
        onRetry={failure.retry}
        centered
      />
    ) : threadFailure !== undefined && !ready ? (
      <TranscriptReadFailed
        failedWith={threadFailure.cause}
        agentId={agent.id}
        onRetry={threadFailure.retry}
        centered
      />
    ) : gone ? (
      <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}>
        {THREAD_GONE_WORDS}
      </EmptyState>
    ) : !rootDrawn ? (
      <ManagerThreadSkeleton />
    ) : (
      <Conversation list={list} place={place}>
        <ConversationContent
          className="manager-thread-log"
          scrollSurface={SCROLL_SURFACE.MANAGER_THREAD}
        >
          <ConversationRows
            keys={keys}
            estimate={CHAT_ROW_ESTIMATE_PX}
            gap={0}
            rowClassName={rowClassOf}
            handle={rowsHandle}
            ownLast={ownLast}
          >
            {(at) => {
              const row = rows[at];

              return row === undefined ? null : (
                <>
                  {drawRow(row)}
                  {at === rows.length - 1 ? trailing : null}
                </>
              );
            }}
          </ConversationRows>
          <div ref={setAskAt} className="manager-thread-ask" />
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    );

  return (
    <ManagerAsksProvider value={asks}>
      <AsksInThreadProvider value>
        <AgentTabFrame label={TAB_WORDS.THREAD} drops>
          <AgentPicturesProvider value={pictures}>
            <UndeliveredLines value={marks}>
              <ThreadGallery media={threadMedia}>
                {log}
                <AgentTabFoot>
                  <ChatThreadBox
                    messages={threadIds}
                    shown={shown}
                    agent={agent}
                    replyScope={askScope}
                    inThread={composer.sendWords}
                    askAt={logDrawn ? askAt : undefined}
                    takesFocus={takesFocus}
                    read={chatBox.transcript}
                    chatBox={chatBox.dock({
                      box: threadReplyBox(box),
                      approvalsWaiting: chatBox.approvals.waiting,
                      transcript: chatBox.transcript,
                      queue: undefined,
                      wording: THREAD_BOX_WORDS,
                      replyScope: logDrawn ? list : undefined,
                      takesFocus,
                      suggestsIn: root,
                    })}
                  />
                </AgentTabFoot>
              </ThreadGallery>
            </UndeliveredLines>
          </AgentPicturesProvider>
        </AgentTabFrame>
      </AsksInThreadProvider>
    </ManagerAsksProvider>
  );
}

export function ManagerThreadBox({
  agent,
  control,
  shown,
  root,
  messages,
  replyScope,
  landed,
  runBefore,
  alone,
}: {
  agent: AgentSummary;
  control: AgentsControl;
  shown: boolean;
  root: string;
  messages: readonly string[];
  replyScope: RefObject<HTMLElement | null>;
  landed: ReadonlySet<string>;
  runBefore: ChatRunMark | undefined;
  alone: boolean;
}): ReactNode {
  const chatBox = useManagerChatBox({
    agent,
    control,
    shown,
    thread: root,
    onOpenTarget: undefined,
    cards: undefined,
  });

  const turnLine = useManagerTurnLine(agent, chatBox);

  const going = chatBox.composer.sent.filter((line) => !landed.has(line.clientKey));
  const goingKeys = new Set(going.map((line) => line.clientKey));

  const places = chatSendingPlaces(
    runBefore,
    chatBox.sending.filter((message) => goingKeys.has(message.clientKey)),
  );

  return (
    <AgentPicturesProvider value={chatBox.pictures}>
      <UndeliveredLines value={chatBox.marks}>
        {going.map((line) => (
          <SendingLine
            key={line.clientKey}
            line={line}
            place={places.get(line.clientKey) ?? CHAT_RUN_ALONE}
            readerId={control.me}
          />
        ))}
        <ThreadHeldReplies messages={messages} />
        {alone ? turnLine : null}
        <div data-place-part="box">
          <ChatThreadBox
            messages={messages}
            shown={false}
            agent={agent}
            replyScope={replyScope}
            inThread={chatBox.composer.sendWords}
            read={chatBox.transcript}
            chatBox={chatBox.dock({
              box: threadReplyBox(chatBox.box),
              approvalsWaiting: chatBox.approvals.waiting,
              transcript: chatBox.transcript,
              queue: undefined,
              wording: THREAD_BOX_WORDS,
              replyScope,
              takesFocus: false,
              suggestsIn: root,
              callable: false,
            })}
          />
        </div>
      </UndeliveredLines>
    </AgentPicturesProvider>
  );
}
