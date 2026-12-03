/**
 * manager-chat-tab.tsx -- a Manager's page as its chat: the messages its people and it sent, drawn from the chat's own rows, the work under them a press away, and the box that sends to it.
 *
 * A Manager's chat is the conversation over its transcript, never the
 * transcript itself: its messages are the chat's own rows
 * (`LIVE_READ.MANAGER_CHAT`), which the host follows while the page shows
 * them and reads older pages of as the reader nears the top, and the page
 * draws them as a chat app does (`managerChatView`): oldest first, in runs
 * by sender, the reader's own at the column's right and everyone else's at
 * its left, the Manager's beside its face and under its name. A Manager
 * opens its own chat with a first turn of its own (`manager-intro.ts`), so
 * nothing stands above its first message but, in the reader's Chief of
 * Staff's, the setup left. Each message is a row of the log's run
 * (`ConversationRows`), drawn only near the view, which opens at the chat's
 * end and keeps to it as messages land, and which ⌘F reads by its words.
 *
 * The transcript is the work under the chat, read beside it only for what
 * a chat shows of it: whether a turn is under way, which the quiet working
 * line the chat ends on says, never a row of the Manager's
 * (`chat-working-line.tsx`), and each turn's work, which Show work opens
 * under the Manager's first message of the turn, among its actions and in
 * its menu, and which the working line opens below it, as a fold, for the
 * turn under way.
 * The apps the Manager's computer calls use float over the chat's end, as
 * over an agent's log (`ComputerDock`), while the calls stay in the work.
 * A call the Manager holds for the reader's answer stands at the chat's
 * foot, its answers under it, since the work it stands in is a press away. A
 * message the reader sends goes to the chat (`agents.chat.send`) and stands
 * drawn at its end from the moment it is sent, as the host draws it on its
 * way, until its row lands; one refused stands faded, "Not sent" under it
 * with Retry and Delete in words, as a team channel marks one
 * (`NotSentLine`). Each message may be given
 * the reader's 👍, 👎, or any emoji from its actions, and wears the reactions it was
 * given under its words (`manager-chat-reactions.tsx`). The first message
 * after the reader's mark, where the chat stood unread as the page opened
 * or where the reader marked one of its messages unread, stands under New
 * (`manager-chat-looks.ts`). A thread opened in its own tab moves the
 * reader's mark of that thread as they look at it (`useManagerThreadLooks`),
 * and stands New over the first reply someone else wrote past the mark it
 * found as it was first shown, held there while it stays shown
 * (`useThreadNewLine`).
 * The reader's own message offers Edit, which writes its words again where
 * it stands, as a channel's edit does, marking it edited and telling the
 * Manager, and never takes the Manager back (`manager-chat-edit.tsx`). No
 * message of the chat offers Rewind conversation to here, as a channel takes
 * nothing back; the rewind itself stays the agent tab's (`rewind-action.tsx`).
 */

import { bootHolds } from "@repo/features/agent-boot";
import { endLineReason } from "@repo/features/agent-continue-model";
import { endLineParts } from "@repo/features/agent-end-line";
import { goalRuns } from "@repo/features/agent-goal-model";
import { computerAppsOf } from "@repo/features/agent-parts";
import { teammateStarter } from "@repo/features/agent-starter";
import { turnUnderWay } from "@repo/features/agent-status";
import type {
  AgentChatSendParams,
  ManagerChatSending,
  SendingMessage,
} from "@repo/features/agent-view";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { type MessageReminder, threadMessageReminder } from "@repo/features/inbox-feed-model";
import { INBOX_EVENT_WORDS } from "@repo/features/inbox-list-model";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import {
  CHAT_THREAD_LINE,
  type ChatAskResolve,
  type ChatThreadAsk,
  chatAsksByMessage,
  chatThreadAsk,
  chatThreadLines,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { newestChatPage } from "@repo/features/manager-chat-thread-summary";
import {
  CHAT_LANDING,
  CHAT_RUN_ALONE,
  type ChatRunPlace,
  chatMessageLanding,
  type ManagerChatLine,
  managerChatView,
  managerWorkingLine,
} from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import type { MessageFileChip } from "@repo/features/message-files";
import {
  type NewLineMark,
  type NewLineMessage,
  newLineAt,
  newLineHolds,
  paneNewLineOf,
} from "@repo/features/new-line-model";
import { OLDER_READ, olderAskedHere } from "@repo/features/older-reads";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { AppManagerChatThread, ManagerChatGap } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  ChannelMessage,
  EmptyState,
  GlyphSlot,
  NewMessagesRule,
  STATUS_TONE,
  ThreadRule,
  TIME_LOOK,
  Time,
  useMinute,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import {
  CONVERSATION_ALIGN,
  Conversation,
  ConversationContent,
  type ConversationPlace,
  ConversationRows,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import { ICON_SIZE } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useUntilFound } from "@repo/ui/use-until-found";
import type { VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useFindOpen } from "../find-in-tab.js";
import {
  managerChatQuery,
  managerChatRetryMutation,
  managerChatThreadQuery,
  managerChatThreadRetryMutation,
  managerThreadsQuery,
  useHeld,
} from "../live-reads.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { keepPictureRead } from "../picture-query.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoor } from "../steady-door.js";
import { useToast } from "../toast.js";
import { type FindRow, useVirtualFind } from "../virtual-find.js";
import {
  ApprovalsProvider,
  heldCallPart,
  useAgentApprovals,
  useApprovingSend,
} from "./agent-approvals.js";
import { AgentBootLine, bootLineOf } from "./agent-boot-line.js";
import { type AgentBox, threadReplyBox, useAgentBox } from "./agent-box.js";
import { BUTTON, type ComposerWords } from "./agent-composer.js";
import { AgentComposerDock, boxTakesWords } from "./agent-composer-dock.js";
import { AgentEndRow } from "./agent-end-row.js";
import { useCallRoute } from "./agent-machines.js";
import {
  agentLines,
  agentName,
  macOwnerOf,
  providerOf,
  SENT_LINE_STATE,
  type SentLine,
  tabTurnOf,
  WORKING_PHASE,
  workingLineWords,
} from "./agent-model.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import type { DelegationDoors } from "./agent-tab.js";
import { LOG_ROW_CLASS, ToolCallView, TurnWorkRows } from "./agent-tab.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { ManagerChatSkeleton, ManagerThreadSkeleton } from "./agent-tab-skeleton.js";
import { useChatMessageActions } from "./chat-message-actions.js";
import { ChatMessageBody } from "./chat-message-body.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { ChatWorkingLine, useLiveWorkToggle } from "./chat-working-line.js";
import { useChiefComposerAsks } from "./chief-composer.js";
import {
  ChiefModelsUnread,
  ChiefSetupCards,
  isOwnChiefOfStaff,
  useChiefBox,
} from "./chief-setup.js";
import { ComputerDock } from "./computer-dock.js";
import { AskAnswerMessage, AskResolvedMessage } from "./feed-message.js";
import { type MessageReminding, messageReminding, NOT_REMINDING } from "./inbox-remind.js";
import { sameFields, useKept } from "./kept-draws.js";
import { LogGap } from "./log-gap.js";
import {
  ChatMessageAsk,
  ChatThreadBox,
  type ManagerAsks,
  ManagerAsksProvider,
  useChatAsks,
  useMessageResolve,
} from "./manager-chat-ask.js";
import { type ChatEdit, ChatEditField, useChatEdit } from "./manager-chat-edit.js";
import { useManagerChatLooks, useManagerThreadLooks } from "./manager-chat-looks.js";
import { type ChatReact, ChatReactions, useChatReact } from "./manager-chat-reactions.js";
import {
  THREAD_WORDS,
  ThreadAskRule,
  ThreadSummary,
  useChatPlace,
  useThreadDoors,
} from "./manager-chat-threads.js";
import { CHAT_MESSAGE_GONE, useMessageAsked, useMessageReveal } from "./message-links.js";
import { REPLY_SCOPE, ReplyToSelection, useBoxReplyDoor } from "./reply-to-selection.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { type AgentThreads, ThreadsDock } from "./threads-dock.js";
import { CallPlaceProvider } from "./transcript-blocks.js";
import { OlderReadFailed, TranscriptReadFailed } from "./transcript-read-failed.js";
import { NotSentLine, UndeliveredLines, useSentLineMarks } from "./undelivered-mark.js";
import {
  fileUrl,
  type MessageSender,
  type MessageUnsender,
  useAgentComposer,
} from "./use-agent-composer.js";
import { useAgentEndDoors } from "./use-agent-end-doors.js";
import { useAgentQueue, useQueueEditing } from "./use-agent-queue.js";
import { useAgentTranscript } from "./use-agent-transcript.js";
import type { AgentsControl } from "./use-agents.js";

/** A Manager as its chat draws it: its name over each run of its messages, and its face beside the run, none where a service older than faces answers. */
interface ChatManagerLook {
  readonly agentId: string;
  readonly name: string;
  readonly face: ManagerFaceValue | undefined;
}

/** What each message of the chat reads beside its row: the Manager it is the chat of, the reader, and how each turn's work is drawn. */
interface ChatDoors {
  /** The Manager whose chat it is, which each message's link names it under. */
  readonly agentId: string;
  readonly manager: ChatManagerLook;
  readonly readerId: string | undefined;
  readonly delegation: DelegationDoors;
  /** The chat's threads, which its rows open; none in a thread's own tab, whose rows open no thread, nor where nothing beside the chat shows a thread. */
  readonly thread?: ChatThreadDoors | undefined;
  /** Gives a message the reader's reaction of any emoji, or takes it off. */
  readonly react: ChatReact;
  /** The reader's edit of their own messages: which stands open, and its presses. */
  readonly edit: ChatEdit;
  /** Moves the reader's mark of the chat back to just before one of its messages, which its menu's Mark as unread presses; none in a thread's tab. */
  readonly markUnread?: ((message: ManagerChatLiveMessage) => void) | undefined;
  /** The reader's reminders on the chat's threads, which each message offers to set on itself and marks where one came due on it. */
  readonly reminders: ChatReminders;
}

/** A message's own reminder offer and mark, by the thread it stands in (`messageReminding`). */
type ChatReminders = (message: ManagerChatLiveMessage) => MessageReminding;

/** The chat's threads as its rows read them: each root's replies by the root's id, the thread its page's side panel shows, and the press that opens one there. */
interface ChatThreadDoors {
  readonly replies: ReadonlyMap<string, readonly ManagerChatLine[]>;
  readonly open: string | undefined;
  readonly onOpen: (root: string) => void;
  /** The messages the chat's newest page holds, which its live read answers anew as they move, so their summaries are the service's word now; any other row's summary stands as its older page was read. */
  readonly live: ReadonlySet<string>;
}

/** What a row offers of its thread: the summary of its replies under it, and the press its actions' Reply in thread opens it by; nothing in a thread's tab. A reply posted to the chat too opens the thread it stands in. */
interface RowThread {
  readonly summary: ReactNode;
  /** Opens the thread, which its actions' Reply in thread presses; none in a thread's tab. */
  readonly onOpen: (() => void) | undefined;
  /** Whether this message's thread stands open beside the chat. */
  readonly open: boolean;
}

/**
 * The reader's reminders on the Manager's chat threads, as its rows offer
 * and mark them: each message offers to set its thread's one reminder on
 * itself (`AGENTS_REMIND_THREAD`), a reply its thread's; the message it
 * stands on offers Change and Remove, and wears its mark once it came due.
 * Only a thread the reader's threads read carries offers one, so a message
 * no one replied to, or one of a thread past the read's first page, offers
 * none, since no read would show the reminder set there.
 */
function useChatReminders(agentId: string, readerId: string | undefined): ChatReminders {
  const threads = heldValue(useHeld(managerThreadsQuery(readerId)))?.threads;
  const now = useMinute();
  const { mutate: remindThread } = useMutation(actMutation(ACT_KIND.AGENTS_REMIND_THREAD));

  return useMemo(() => {
    const standing = new Map<string, MessageReminder | undefined>(
      (threads ?? [])
        .filter((thread) => thread.agentId === agentId)
        .map((thread) => [thread.rootId, threadMessageReminder(thread, now)]),
    );

    // Note that a message offers a reminder only on a thread the reader's threads read carries, since one set on any other, such as a lone message's, no read would show, change, or mark.
    return (message) => {
      const root = message.threadRoot ?? message.id;

      if (!standing.has(root)) return NOT_REMINDING;

      return messageReminding(message.id, standing.get(root), (until, messageId) =>
        remindThread({
          agentId,
          thread: root,
          until,
          ...(until === null ? undefined : { messageId }),
        }),
      );
    };
  }, [threads, agentId, now, remindThread]);
}

function threadOf(message: ManagerChatLiveMessage, doors: ChatDoors): RowThread {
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
        summary={message.threadRoot === null ? message.thread : undefined}
        live={thread.live.has(root)}
        face={doors.manager.face}
        open={thread.open === root}
        onOpen={onOpen}
      />
    ),
  };
}

/** The place a message of the chat is linked by: under its Manager, by the chat's own id for it, as a transcript's message is (`message-links.tsx`), whether it stands in the chat or in a thread. */
function chatMessagePlace(doors: ChatDoors, messageId: string): LinkDestination {
  return { kind: LINK_DESTINATION.MESSAGE, agentId: doors.agentId, messageId };
}

/** When a message was sent, as its row's head names it. */
function sentTime(at: number): ReactNode {
  return <Time at={at} look={TIME_LOOK.DAY} />;
}

/** The Manager's picture at a row's seat: its face, or the agent's glyph where a service older than faces names none. */
function ChatFace({ face }: { face: ManagerFaceValue | undefined }): ReactNode {
  return face === undefined ? (
    <GlyphSlot size={ICON_SIZE.LARGE}>
      <EntityGlyph kind={ENTITY_KIND.AGENT} />
    </GlyphSlot>
  ) : (
    <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />
  );
}

/**
 * The Manager's name over a run of its messages, as every other sender's
 * name is drawn (`ActorRef`): washed under the pointer, hanging its card.
 * It opens nothing, since its chat is the page it stands on.
 */
function ManagerName({ manager }: { manager: ChatManagerLook }): ReactNode {
  const actor: Actor = {
    kind: ACTOR_KIND.AGENT,
    agentId: manager.agentId,
    name: manager.name,
    provider: undefined,
    state: ACTOR_STATE.REST,
    face: manager.face,
  };

  return <ActorRef actor={actor} nameOnly />;
}

/** Whether a turn's work stands open under the message that opens it, closed until Show work opens it. */
function useWorkToggle(): ChatWorkToggle {
  const [shown, setShown] = useState(false);

  return { shown, onToggle: () => setShown((was) => !was), onShow: () => setShown(true) };
}

/**
 * One of the Manager's messages: its words in a bubble at the column's left,
 * under its name where it opens its run, beside its face, with the actions
 * every message of the chat offers (`useChatMessageActions`), Show work in
 * its menu where it is the first the Manager sent in a turn that did work,
 * which opens the turn's work under it; its files over the words; when it was sent under the run's
 * last.
 */
function ManagerMessage({
  line,
  doors,
  work,
}: {
  line: ManagerChatLine;
  doors: ChatDoors;
  work: ReactNode | null;
}): ReactNode {
  const { message, place } = line;
  const thread = threadOf(message, doors);
  const toggle = useWorkToggle();
  const workToggle = work === null ? undefined : toggle;
  const link = chatMessagePlace(doors, message.id);
  const { markUnread } = doors;
  const onMarkUnread = markUnread === undefined ? undefined : () => markUnread(message);
  const resolve = useMessageResolve(message.id);
  const { remind, reminded, remindedAt, onRemoveReminder } = doors.reminders(message);

  const actions = useChatMessageActions({
    message,
    react: doors.react,
    onThread: thread.onOpen,
    link,
    onMarkUnread,
    work: workToggle,
    resolve,
    remind,
  });

  // Note that while a find stands open the closed work is drawn hidden until found, so ⌘F reaches it and a match there opens it, as a closed fold's body is.
  const finding = useFindOpen();
  const workDrawn = work !== null && (toggle.shown || finding);

  // Note that a find opens the work rather than toggling it, because a match in a cut code card inside tells both that card and this rest, and two toggles would cancel.
  const workRest = useUntilFound<HTMLDivElement>(workDrawn && !toggle.shown, toggle.onShow);

  return (
    <ChatMessageBody message={message}>
      {(body) => (
        <>
          <ChannelMessage
            messageId={message.id}
            avatar={<ChatFace face={doors.manager.face} />}
            name={<ManagerName manager={doors.manager} />}
            at={sentTime(message.createdAt)}
            continues={!place.opens}
            open={thread.open}
            reminded={reminded}
            remindedAt={remindedAt}
            onRemoveReminder={onRemoveReminder}
            contextMenu={actions.contextMenu}
            held={actions.held}
            actions={actions.bar}
            under={
              <>
                <ChatMessageAsk messageId={message.id} />
                <ChatReactions message={message} react={doors.react} />
                {/* Note that the turn's work opens under its first message, in the order it was done, as the working line opens the turn's under way. */}
                {workDrawn ? (
                  <div ref={workRest} data-turn-work="">
                    {work}
                  </div>
                ) : null}
                {thread.summary}
              </>
            }
          >
            {body.files}
            {/* Note that a message's words may be quoted into a thread's box by Reply over them, as an agent's are into its own. */}
            {body.words === null ? null : (
              <div className="contents" {...{ [REPLY_SCOPE]: "" }}>
                {body.words}
              </div>
            )}
          </ChannelMessage>
          {actions.menu}
        </>
      )}
    </ChatMessageBody>
  );
}

/**
 * A person's message: the reader's own in a bubble at the column's right,
 * and anyone else's at its left, under their name where it opens their run
 * and beside their picture, each of which opens their page as their name
 * does wherever the window names them (`ActorRef`), its files over the words, the actions
 * every message of the chat offers (`useChatMessageActions`), and when it
 * was sent under the run's last. The reader's own offers Edit in its menu,
 * which opens its words in a box where they stand; one edited says so after
 * its words.
 */
function PersonMessage({ line, doors }: { line: ManagerChatLine; doors: ChatDoors }): ReactNode {
  const { message, place } = line;
  const own = message.authorUserId !== null && message.authorUserId === doors.readerId;

  const sender = usePerson(
    message.authorUserId === null
      ? undefined
      : { userId: message.authorUserId, name: message.authorName },
  );

  const { edit } = doors;
  const avatar = <ActorRef actor={sender} size={ACTOR_SIZE.CARD} faceOnly />;
  const name = <ActorRef actor={sender} nameOnly byName />;

  // Note that the message open for writing again stands in its own row under its sender, its files over the box as over its words, since an edit writes its words alone.
  if (own && edit.editing === message.id) {
    return (
      <ChatMessageBody message={message}>
        {(body) => (
          <ChannelMessage
            messageId={message.id}
            avatar={avatar}
            name={name}
            at={sentTime(message.createdAt)}
            continues={!place.opens}
          >
            {body.files}
            <ChatEditField
              messageId={message.id}
              words={message.text}
              box={edit.box}
              onSave={(text) => edit.onSave(message.id, text, message.text)}
              onCancel={edit.onClose}
            />
          </ChannelMessage>
        )}
      </ChatMessageBody>
    );
  }

  // Note that the row is drawn inside its sent message, so its Copy reads the files its words name and carries them, as the words draw them.
  return (
    <ChatMessageBody message={message}>
      {(body) => (
        <PersonMessageRow
          line={line}
          doors={doors}
          own={own}
          avatar={avatar}
          name={name}
          body={body}
        />
      )}
    </ChatMessageBody>
  );
}

/** A person's message as its row, under its sent message's files: its words and files, the actions every message of the chat offers, Edit among them on the reader's own, and its reactions and thread under it. */
function PersonMessageRow({
  line,
  doors,
  own,
  avatar,
  name,
  body,
}: {
  line: ManagerChatLine;
  doors: ChatDoors;
  own: boolean;
  avatar: ReactNode;
  name: ReactNode;
  body: SentMessageBody;
}): ReactNode {
  const { message, place } = line;
  const thread = threadOf(message, doors);
  const { markUnread, edit } = doors;
  const { remind, reminded, remindedAt, onRemoveReminder } = doors.reminders(message);

  const actions = useChatMessageActions({
    message,
    react: doors.react,
    onThread: thread.onOpen,
    link: chatMessagePlace(doors, message.id),
    onEdit: own ? () => edit.onOpen(message.id) : undefined,
    onMarkUnread: markUnread === undefined ? undefined : () => markUnread(message),
    remind,
  });

  return (
    <>
      <ChannelMessage
        messageId={message.id}
        avatar={avatar}
        name={name}
        at={sentTime(message.createdAt)}
        continues={!place.opens}
        open={thread.open}
        reminded={reminded}
        remindedAt={remindedAt}
        onRemoveReminder={onRemoveReminder}
        contextMenu={actions.contextMenu}
        held={actions.held}
        edited={message.editedAt !== null}
        actions={actions.bar}
        under={
          <>
            <ChatReactions message={message} react={doors.react} />
            {thread.summary}
          </>
        }
      >
        {body.files}
        {body.words}
      </ChannelMessage>
      {actions.menu}
    </>
  );
}

/** One of the reader's messages on its way to the chat, or refused: their row in the run it will stand in once sent, under their name where it opens one, its files over its words, or faded over the line saying it was not sent. */
function SendingLine({
  line,
  place,
  readerId,
}: {
  line: SentLine;
  place: ChatRunPlace;
  readerId: string | undefined;
}): ReactNode {
  const refused = line.state !== SENT_LINE_STATE.PENDING;
  const { members } = useMemberDirectory();
  const name = members?.find((member) => member.userId === readerId)?.name ?? "";
  const reader = usePerson(readerId === undefined ? undefined : { userId: readerId, name });

  const files = line.attachments.map(
    (file): MessageFileChip => ({ name: file.name, mediaType: file.mediaType, url: fileUrl(file) }),
  );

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
            under={refused ? <NotSentLine messageId={line.id} /> : undefined}
          >
            {body.files}
            {body.words}
          </ChannelMessage>
        </div>
      )}
    </SentMessage>
  );
}

/** A message's files by the ids this window keeps their bytes under, by the key the message went under, which its Retry carries again. */
type SentFiles = Map<string, NonNullable<SendingMessage["files"]>>;

/**
 * A message's files by the ids this window keeps their bytes under: those
 * kept as it went, else the bytes the host's record of the send carries,
 * kept now under ids of their own, as once its tab closed and opened again,
 * so its Retry and Edit carry them whole.
 */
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
    keepPictureRead(client, agentId, id, fileUrl(file));

    return { name: file.name, mediaType: file.mediaType, id };
  });

  kept.set(message.clientKey, files);

  return files;
}

/** The reader's messages on their way to the chat, as the box's lines read them: each under its key, which its Retry sends again with its files (`files`), and its Delete lets go by. */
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

/** What a row of the chat's log, or of a thread's, draws: the setup the reader's Chief of Staff still waits on, a message of the chat, the rule counting a thread's replies, or one of the reader's on its way. */
const CHAT_ROW = {
  /** The cards heading the reader's Chief of Staff's chat while setup is left (`chief-setup.tsx`). */
  SETUP: "setup",
  MESSAGE: "message",
  /** A member's answer on the Inbox thread of an ask the thread's messages carry, laid among them where it was written (`chatThreadLines`). */
  ANSWER: "answer",
  /** A member's resolve without an answer of an ask the thread's messages carry, laid where an answer would be (`chatThreadLines`). */
  RESOLVED: "resolved",
  RULE: "rule",
  SENDING: "sending",
  /** Where messages not read stand between those held, read as the reader reaches it (`ChatGap`). */
  GAP: "gap",
} as const;

/** One row of the chat's log, or of a thread's, under the key the log keeps it by. */
type ChatRow =
  | { readonly kind: typeof CHAT_ROW.SETUP; readonly key: string }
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
  | { readonly kind: typeof CHAT_ROW.RULE; readonly key: string; readonly count: number }
  | { readonly kind: typeof CHAT_ROW.GAP; readonly key: string; readonly gap: ManagerChatGap }
  | {
      readonly kind: typeof CHAT_ROW.SENDING;
      readonly key: string;
      readonly line: SentLine;
      readonly place: ChatRunPlace;
    };

/** The key the setup's row stands under, which no message's id is. */
const SETUP_KEY = "setup";

/** The key a thread's rule stands under, which no message's id is. */
const RULE_KEY = "rule";

/** The run of a chat with no row yet, whose one row is what stands after the messages, under a key no message's id is; the log counts only the messages as lines landed below (`lines`). */
const TRAILING_ONLY_KEYS: readonly string[] = ["trailing"];

/** The height a row of the chat is taken to have before it is drawn and measured, in pixels: a short message's, with the step before it. */
const CHAT_ROW_ESTIMATE_PX = 88;

/** A message's row, under the key it was written under, which its line on its way stood under, so the row lands in that line's place. */
function messageRowOf(line: ManagerChatLine): ChatRow {
  return { kind: CHAT_ROW.MESSAGE, key: line.message.clientKey, line };
}

/** The reader's messages on their way as rows, each under the key it went under, in the run the channel's view placed it in (`ChatSendingPlaces.channel`). */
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

/**
 * The chat's messages as rows, oldest first, each gap where its messages
 * stand between them, under the key of the message under it, and the
 * message over a gap opening a run of its own, as no run reads across
 * messages not drawn.
 */
function messageRowsOf(
  lines: readonly ManagerChatLine[],
  gaps: readonly ManagerChatGap[],
  headed: Set<string>,
): readonly ChatRow[] {
  const waiting = gaps.toSorted((one, other) => one.below - other.below);

  const rows = lines.flatMap((line): readonly ChatRow[] => {
    const over = waiting.filter((gap) => gap.below < line.message.seq);
    waiting.splice(0, over.length);
    // Note that a message once drawn opening a run keeps its head while the chat stands, so a gap closing over it, or a neighbor changing, never folds a row drawn under its sender's name.
    const opens = line.place.opens || over.length > 0 || headed.has(line.message.id);

    if (opens) headed.add(line.message.id);

    const row = messageRowOf(
      opens === line.place.opens ? line : { ...line, place: { ...line.place, opens } },
    );

    return [...over.map(gapRowOf), row];
  });

  // Note that a gap whose newer messages are all replies in threads has no message of the chat over it, so it stands after the chat's newest, where the reader still reaches it.
  return [...rows, ...waiting.map(gapRowOf)];
}

/** A gap's row, under the key of the message under it, which no message's key is. */
function gapRowOf(gap: ManagerChatGap): ChatRow {
  return { kind: CHAT_ROW.GAP, key: String(gap.below), gap };
}

/** The chat's log as rows: the setup heading it where `setup` says and the chat's start is read (`start`); its messages oldest first, its gaps among them, and the reader's on their way after them. */
function chatRowsOf(
  start: boolean,
  setup: boolean,
  lines: readonly ManagerChatLine[],
  gaps: readonly ManagerChatGap[],
  headed: Set<string>,
  sent: readonly ChatRow[],
): readonly ChatRow[] {
  return [
    ...(start && setup ? [{ kind: CHAT_ROW.SETUP, key: SETUP_KEY } as const] : []),
    ...messageRowsOf(lines, gaps, headed),
    ...sent,
  ];
}

const NO_GAPS: readonly ManagerChatGap[] = [];

/** A gap of the chat, read before the oldest message held over it as the reader reaches it (`LogGap`), which the host lays inside it. */
function ChatGap({ agentId, gap }: { agentId: string; gap: ManagerChatGap }): ReactNode {
  const { mutate, isPending, isError, data } = useMutation(
    actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_OLDER),
  );

  // Note that a read the service did not answer comes back as its answer, not as an error, and offers Retry all the same.
  const unanswered = data !== undefined && "failure" in data;

  return (
    <LogGap
      at={String(gap.above)}
      onRead={() => mutate({ agentId, before: gap.above })}
      reading={isPending}
      failed={isError || unanswered}
    />
  );
}

/** A gap of a thread, read before the oldest reply held over it as the reader reaches it (`LogGap`), which the host lays inside it. */
function ThreadGap({
  agentId,
  root,
  gap,
}: {
  agentId: string;
  root: string;
  gap: ManagerChatGap;
}): ReactNode {
  const { mutate, isPending, isError, data } = useMutation(
    actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER),
  );

  const unanswered = data !== undefined && "failure" in data;

  return (
    <LogGap
      at={String(gap.above)}
      onRead={() => mutate({ agentId, root, before: gap.above })}
      reading={isPending}
      failed={isError || unanswered}
    />
  );
}

/** Each message's row key by the message's id, as a log keeps its rows (`messageRowOf`), but for `but`, a thread's own root. */
function rowKeysById(rows: readonly ChatRow[], but?: string): ReadonlyMap<string, string> {
  return new Map(
    rows.flatMap((row) =>
      row.kind === CHAT_ROW.MESSAGE && row.line.message.id !== but
        ? [[row.line.message.id, row.key] as const]
        : [],
    ),
  );
}

/** The thread's asks as `chatThreadLines` reads them: each item one of its messages carries, with its Inbox thread. */
function threadAsksOf(
  lines: readonly ManagerChatLine[],
  asks: ManagerAsks | undefined,
): readonly ChatThreadAsk<InboxItem>[] {
  return lines.flatMap((line) => {
    const item = asks?.byMessage.get(line.message.id);

    return item === undefined ? [] : [chatThreadAsk(item, item.thread ?? NO_INBOX_MESSAGES)];
  });
}

/**
 * A thread's log as rows: the message it stands on, the rule counting its
 * replies, its replies oldest first with each answer given in the Inbox to
 * one of its asks laid in where it was written, as the member's own
 * message (`chatThreadLines`), as a feed's card lays it, and the reader's
 * on their way after them, each resolve of one without an answer laid in
 * as an answer is. A plain reply on an ask's item stands as the
 * chat row the service writes beside it, never as its Inbox copy. Note
 * that the root stands first whatever was written before it.
 */
function threadRowsOf(
  root: ManagerChatLine,
  replies: readonly ManagerChatLine[],
  asks: ManagerAsks | undefined,
  sent: readonly ChatRow[],
  gaps: readonly ManagerChatGap[],
): readonly ChatRow[] {
  const lines = [root, ...replies];
  const byId = new Map(lines.map((line) => [line.message.id, line] as const));

  const threadLines = chatThreadLines(
    lines.map((line) => line.message),
    threadAsksOf(lines, asks),
  ).filter((line) => line.kind !== CHAT_THREAD_LINE.INBOX || line.message.answers !== undefined);

  const laid = threadLines.flatMap((line, at): ChatRow[] => {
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

    const chatLine = byId.get(line.message.id);

    if (chatLine === undefined || chatLine === root) return [];

    // Note that a message laid after an answer opens a run of its own, under its sender's name, since the chat ran its sender's run past the answer unseen.
    const before = threadLines[at - 1];
    const afterAnswer = before !== undefined && before.kind !== CHAT_THREAD_LINE.CHAT;

    return [
      messageRowOf(
        afterAnswer ? { ...chatLine, place: { ...chatLine.place, opens: true } } : chatLine,
      ),
    ];
  });

  // Note that the reader's first line on its way after an answer opens a run of its own too, since its sender's run was grouped past the answer unseen.
  const last = laid.at(-1)?.kind;
  const opensAfterAnswer = last === CHAT_ROW.ANSWER || last === CHAT_ROW.RESOLVED;
  const [first, ...rest] = sent;

  const going =
    opensAfterAnswer && first?.kind === CHAT_ROW.SENDING
      ? [{ ...first, place: { ...first.place, opens: true } }, ...rest]
      : sent;

  return [
    messageRowOf(root),
    { kind: CHAT_ROW.RULE, key: RULE_KEY, count: laid.length },
    ...withGapRows(laid, gaps),
    ...going,
  ];
}

/** A thread's rows, oldest first, each gap of its read laid before the first reply newer than it, and one with no reply newer than it after them all. */
function withGapRows(
  rows: readonly ChatRow[],
  gaps: readonly ManagerChatGap[],
): readonly ChatRow[] {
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

/**
 * Each row's class in its log: a message going on its sender's run stands
 * right under the one before it, the two parted only by the padding each
 * message keeps alike above and below (`ChannelMessage`), as a channel
 * stands one sender's run, and every other row a step from it (tasks.css).
 */
function useChatRowClass(
  rows: readonly ChatRow[],
  newKey?: string | undefined,
): (index: number) => string {
  return useCallback(
    (index: number) => {
      if (index === 0) return LOG_ROW_CLASS;
      const row = rows[index];

      // Note that the message under New opens a run of its own (`newKeyOf`).
      const continues =
        (row?.kind === CHAT_ROW.MESSAGE && !row.line.place.opens && row.key !== newKey) ||
        (row?.kind === CHAT_ROW.SENDING && !row.place.opens);

      return continues ? LOG_ROW_CLASS : `${LOG_ROW_CLASS} agent-log-row-next`;
    },
    [rows, newKey],
  );
}

/** A row as ⌘F reads it before it is drawn: its words; a thread's rule has none. */
function findRowOf(row: ChatRow): FindRow {
  if (row.kind === CHAT_ROW.RULE || row.kind === CHAT_ROW.SETUP || row.kind === CHAT_ROW.GAP)
    return { key: row.key, words: "" };

  if (row.kind === CHAT_ROW.ANSWER) return { key: row.key, words: row.message.text };

  if (row.kind === CHAT_ROW.RESOLVED) {
    return { key: row.key, words: row.resolve.note?.text ?? INBOX_EVENT_WORDS.RESOLVED };
  }

  return {
    key: row.key,
    words: row.kind === CHAT_ROW.MESSAGE ? row.line.message.text : row.line.text,
  };
}

/** The key of the reader's newest line, which takes the log to its end as it lands: one on its way, or their newest message the chat holds; none where they wrote none. */
function ownLastOf(rows: readonly ChatRow[], readerId: string | undefined): string | undefined {
  return rows.findLast(
    (row) =>
      row.kind === CHAT_ROW.SENDING ||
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

/** The key of the row New stands over: the first message after `newAfter`, skipping the reader's own where `readerId` names them; none where New stands nowhere. */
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

/** No row for ⌘F to read, while no find stands. */
const NO_FIND_ROWS: readonly FindRow[] = [];

/** No pictures drawn as a set, as a person's message draws its files as chips. */

/** No message on its way. */
const NONE_SENDING: readonly ManagerChatSending[] = [];

/** No row, while a thread's message is not read yet. */
const NO_ROWS: readonly ChatRow[] = [];

/** A thread's words not drawn yet, which no Reply stands over. */
const NO_SCOPE: RefObject<HTMLElement | null> = { current: null };

/** Nothing to do. */
const NOTHING = (): void => {};

/** No reply in a thread. */
const NO_LINES: readonly ManagerChatLine[] = [];

/** No message of an ask's Inbox thread, for an item read without its thread. */
const NO_INBOX_MESSAGES: readonly InboxMessage[] = [];

/** What a Manager's chat tab is handed beside the agent, as an agent's tab is. */
interface ManagerChatTabDoors {
  readonly agent: AgentSummary;
  readonly control: AgentsControl;
  /** Whether the tab is on screen. */
  readonly shown: boolean;
  /** Opens what one of its calls is about, from a turn's work; none where nothing opens it. */
  readonly onOpenTarget?: DelegationDoors["onOpenTarget"];
  /** The cards a turn's work's rows hang. */
  readonly cards?: DelegationDoors["cards"];
  /** The threads the Manager posted that wait on the reader (`ThreadsDock`). */
  readonly threads?: AgentThreads | undefined;
}

/** The message `messageId`'s thread stands on, where the reader's threads hold it among a thread's latest replies; none otherwise. */
function threadRootOf(
  threads: readonly ManagerThreadView[] | undefined,
  agentId: string,
  messageId: string,
): string | undefined {
  return threads?.find(
    (each) => each.agentId === agentId && each.replies.some((reply) => reply.id === messageId),
  )?.rootId;
}

/** The message a thread's read stands on, as its replies name it, or its root where it holds no reply; none before it answers. */
function rootOfThreadRead(thread: AppManagerChatThread | undefined): string | undefined {
  if (thread === undefined) return undefined;

  return (
    thread.root?.id ??
    thread.messages.find((message) => message.threadRoot !== null)?.threadRoot ??
    undefined
  );
}

/** A thread's read as the chat's messages beside it: its replies and the message it stands on. */
function threadMessagesOf(
  thread: AppManagerChatThread | undefined,
): readonly ManagerChatLiveMessage[] | undefined {
  if (thread?.root === undefined) return thread?.messages;

  return [...thread.messages, thread.root];
}

/** The Manager's asks the chat stands with those a thread's read carries beside them, keyed by their messages, the newer revision standing where both carry one; the chat's alone where the thread carries none. */
function withThreadAsks(
  asks: ManagerAsks | undefined,
  thread: readonly InboxItem[] | undefined,
  managerId: string,
): ManagerAsks | undefined {
  if (asks === undefined || thread === undefined || thread.length === 0) return asks;
  const byMessage = new Map(asks.byMessage);

  let moved = false;

  // Note that the newer revision of an item stands whichever read carried it, as the Manager's page weighs the Inbox's copies.
  for (const [message, item] of chatAsksByMessage(thread, managerId)) {
    const held = byMessage.get(message);

    if (held !== undefined && held.revision >= item.revision) continue;
    byMessage.set(message, item);
    moved = true;
  }

  return moved ? { ...asks, byMessage } : asks;
}

/** No messages held, as a chat not read yet holds. */
const NO_MESSAGES: readonly ManagerChatLiveMessage[] = [];

/**
 * The chat's messages with a thread's read beside them (`thread`), newest
 * first, as the chat's view reads them: each of the thread's replies the
 * chat does not hold laid among them by `seq`. Note that the root stays as
 * the chat holds it, with its thread's summary, since the thread's read
 * carries it without one.
 */
function withThreadReplies(
  messages: readonly ManagerChatLiveMessage[] | undefined,
  thread: readonly ManagerChatLiveMessage[] | undefined,
): readonly ManagerChatLiveMessage[] {
  if (thread === undefined || thread.length === 0) return messages ?? NO_MESSAGES;
  const read = new Map(thread.map((message) => [message.id, message] as const));
  const held = new Set((messages ?? []).map((message) => message.id));
  const replies = thread.filter((message) => !held.has(message.id));

  // Note that a message both hold stands as the thread's read last said it, its reactions and edits, the summary the chat's row carries staying with it.
  const laid = (messages ?? []).map((message) => {
    const fresher = read.get(message.id);

    if (fresher === undefined || fresher === message) return message;

    return message.thread === undefined ? fresher : { ...fresher, thread: message.thread };
  });

  return [...laid, ...replies].toSorted((one, other) => other.seq - one.seq);
}

/**
 * The box writing to a Manager's chat, the chat's own or one of its
 * threads' (`thread`, by the message it stands on), and what both read: the
 * transcript under the chat, the chat's rows, and the box itself, the
 * composer of an agent's tab, which sends to the chat (`agents.chat.send`),
 * in the thread where it is a thread's, and draws the reader's messages on
 * their way there. Note that each box draws only its own messages on their
 * way, the chat's those to the chat itself and a thread's those replying in
 * it, so a refusal is said once, and a thread's box keeps a draft of its own.
 */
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
  const transcript = useAgentTranscript({
    transcript: useMemo(() => ({ kind: TRANSCRIPT_KIND.AGENT, agentId: agent.id }), [agent.id]),
    shown,
  });

  const read = useHeld(managerChatQuery(agent.id));
  // Note that a thread's box reads its thread on its own, which the chat's own page carries none of but its summary.
  const threadRead = useHeld(managerChatThreadQuery(agent.id, thread));
  const threadPage = heldValue(threadRead);
  const { mutateAsync: sendChat } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SEND));
  const { mutateAsync: unsendChat } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_UNSEND));
  const chat = heldValue(read);
  const starter = teammateStarter(agent.startedBy, control.me);
  const approvals = useAgentApprovals({ agent, write: control.onAnswerApproval });

  // Note that the chat is sent no file's id, so the window keeps which bytes each message's files are under itself, for its Retry.
  const sentFiles = useRef<SentFiles>(new Map());
  const queryClient = useQueryClient();

  /** Keeps a message's files by the ids this window holds their bytes under, as the host keeps a message to the agent's. */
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

  // Note that a message to the chat answers as a message to the agent does, with the id the chat holds it under beside it, which the host draws it by.
  const send: MessageSender = useApprovingSend((agentId, message) => {
    keepFiles(message.clientKey, message);

    return sendChat({
      agentId,
      text: message.text,
      clientKey: message.clientKey,
      ...(message.attachments === undefined ? undefined : { attachments: message.attachments }),
      ...(message.retry === undefined ? undefined : { retry: message.retry }),
      ...(thread === undefined ? undefined : { threadRoot: thread }),
    } satisfies AgentChatSendParams).then((answer): AgentActAnswer => {
      if ("failure" in answer) return answer;
      // Note that the box reads the answer as a message's: its agent, its transaction, and whether the service queued it, the id the chat holds it under being the host's to draw it by.
      const { agent: sent, txid, queued } = answer;

      return {
        agent: sent,
        ...(txid === undefined ? undefined : { txid }),
        ...(queued === undefined ? undefined : { queued: true as const }),
      };
    });
  }, approvals);

  const unsend: MessageUnsender = (agentId, clientKey) => unsendChat({ agentId, clientKey });

  const composer = useAgentComposer({
    agentId: agent.id,
    taskId: agent.taskId,
    thread,
    messages: transcript.messages,
    sending: useMemo(
      () =>
        sendingLinesOf(
          (chat?.sending ?? NONE_SENDING).filter((message) => message.threadRoot === thread),
          (message) => filesOf(queryClient, agent.id, sentFiles.current, message),
        ),
      [chat?.sending, queryClient, agent.id, thread],
    ),
    running: turnUnderWay(agent),
    send,
    unsend,
    starter,
    shown,
  });

  const runtime = agent.runtime;

  // Note that the goal is not known until the transcript's first page lands, an empty list before it reading as no goal.
  const goalRunning = useMemo(
    () =>
      transcript.pages === 0
        ? undefined
        : goalRuns(transcript.messages, transcript.hasOlder, runtime),
    [transcript.pages, transcript.messages, transcript.hasOlder, runtime],
  );

  const box = useAgentBox({ agentId: agent.id, agent, agents: control, goalRuns: goalRunning });
  const pictures = useAgentPictureDoor(agent.id);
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
  const name = agentName(agent, control.models);

  const manager = useMemo(
    () => ({ agentId: agent.id, name, face: agent.face }),
    [agent.id, name, agent.face],
  );

  // Note that the reader's messages on their way are placed with the rows, so each stands in the run its row will land in.
  const view = useMemo(
    () =>
      managerChatView(
        withThreadReplies(chat?.messages, threadMessagesOf(threadPage)),
        transcript.messages,
        {
          running,
          sending: chat?.sending ?? NONE_SENDING,
        },
      ),
    [chat?.messages, threadPage, chat?.sending, transcript.messages, running],
  );

  const delegation = useMemo(
    () => ({ models: control.models, onOpenTarget, cards }),
    [control.models, onOpenTarget, cards],
  );

  const react = useChatReact(agent.id);

  // Note that the edit box reads what the chat's own box reads, so it offers the same lists and dictation.
  const editBox = useMemo(
    () => ({ agentId: agent.id, keywords: control.keywords, skills: control.readSkills }),
    [agent.id, control.keywords, control.readSkills],
  );

  const edit = useChatEdit(editBox);
  const reminders = useChatReminders(agent.id, control.me);

  // Note that these doors open no thread; the chat's own rows add theirs.
  const doors: ChatDoors = useMemo(
    () => ({
      agentId: agent.id,
      manager,
      readerId: control.me,
      delegation,
      react,
      edit,
      reminders,
    }),
    [agent.id, manager, control.me, delegation, react, edit, reminders],
  );

  /** The rows of one turn's work, by the transcript line that opened it, which Show work opens under the Manager's first message of the turn. */
  const workOf = (line: ManagerChatLine): ReactNode | null =>
    line.work === undefined ? null : (
      <TurnWorkRows parts={view.work.get(line.work) ?? []} moving={false} delegation={delegation} />
    );

  /** One message of the chat, as its sender draws it, reading `drawn`'s doors: the chat's, or a thread's tab's. */
  const drawLine = (line: ManagerChatLine, drawn: ChatDoors): ReactNode =>
    line.message.authorKind === MANAGER_CHAT_AUTHOR.AGENT ? (
      <ManagerMessage line={line} doors={drawn} work={workOf(line)} />
    ) : (
      <PersonMessage line={line} doors={drawn} />
    );

  // Note that the box, the chat's or a thread's, is the composer of an agent's tab, read off the Manager as every box writing to an agent reads it.
  const dock = (wiring: {
    readonly approvalsWaiting: number;
    readonly queue: Parameters<typeof AgentComposerDock>[0]["queue"];
    readonly box: AgentBox;
    readonly transcript: Parameters<typeof AgentComposerDock>[0]["transcript"];
    readonly wording?: ComposerWords | undefined;
    readonly talks?: boolean | undefined;
    /** Whether the box replies in one of the chat's threads, which keeps its field while the Manager stands archived, as the Inbox's box does; not the chat's own box. */
    readonly inThread?: boolean | undefined;
    /** The thread's words the box stands Reply over, quoting them in, once they are drawn; none for the chat's own box, or while the thread's log is not drawn yet, since Reply listens on the words as it mounts. */
    readonly replyScope?: RefObject<HTMLElement | null> | undefined;
    readonly takesFocus?: boolean | undefined;
    /** Whether the round button may send at all, beside the words: the reader's Chief of Staff's holds it until the models are listed and while no agent of theirs can run it (`useChiefBox`). */
    readonly sendable?: boolean | undefined;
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
        cards={cards}
        keywords={control.keywords}
        skills={control.readSkills}
        closedRemedy={ends.closedRemedy}
        queue={wiring.queue}
        place={{ owner: undefined, route: callRoute, pictures, computerApps }}
        wording={wiring.wording}
        talks={wiring.talks}
        takesFocus={wiring.takesFocus}
        sendable={wiring.sendable}
        archivedField={wiring.inThread === true}
        replyDoor={wiring.replyScope === undefined ? undefined : replyDoor}
      />
      {/* Note that Reply over the thread stands while the box takes words, archived or not, and never once another agent continued the Manager. */}
      {wiring.replyScope === undefined || ends.continuedNote !== undefined ? null : (
        <ReplyToSelection scope={wiring.replyScope} onReply={replyThroughBox} />
      )}
    </>
  );

  return {
    transcript,
    read,
    threadRead,
    chat,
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

/**
 * A Manager's page as its chat (see the file's header): its rows, read
 * newest first and drawn oldest first, the work under them a press away,
 * and its box, which sends to the chat.
 */
export function ManagerChatTab({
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

  const { transcript, read, chat, starter, approvals, composer, box, pictures, ends } = chatBox;
  const { marks, standing, name, view, delegation, drawLine, callRoute } = chatBox;
  const { members, former } = useMemberDirectory();
  const macOwner = useKept(macOwnerOf(agent.startedBy, members, control.me, former), sameFields);
  // The height the Apps in use float takes over the log's end, which the log leaves room for, as an agent's does.
  const [appsRoom, setAppsRoom] = useState(0);

  // Note that the dock reads the reader's messages on their way after the transcript, as an agent's does, so one just sent ends the last turn's apps at once.
  const dockLines = useMemo(
    () =>
      agentLines(
        transcript.messages,
        composer.sent.filter((line) => line.state === SENT_LINE_STATE.PENDING),
      ),
    [transcript.messages, composer.sent],
  );

  const { mutate: retryChat } = useMutation(managerChatRetryMutation());

  const liveWork = useLiveWorkToggle(
    standing.working ? (standing.turnId ?? agent.turnId ?? undefined) : undefined,
  );

  const {
    mutate: readOlder,
    isPending: olderOut,
    isError: olderErred,
    variables: olderAsked,
    data: olderAnswer,
  } = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_OLDER));

  const queue = useAgentQueue(agent.id, transcript.queue);
  const queueEditing = useQueueEditing(composer, queue, pictures);
  const list = useRef<HTMLDivElement>(null);
  const rowsHandle = useRef<VirtualRowsHandle>(null);
  const { newAfter, newOverOwn, markUnread } = useManagerChatLooks(agent.id, agent);

  const { endPress, endTrail, continuable } = ends;

  // Note that a message's thread opens in its page's side panel, where one stands beside the chat; elsewhere its messages offer none.
  const opener = useThreadDoors();
  const live = useMemo(() => newestChatPage(chat?.messages), [chat?.messages]);
  // Where the chat's page keeps it scrolled across visits, where one does.
  const place = useChatPlace();

  const doors = useMemo(
    () =>
      opener === undefined
        ? { ...chatBox.doors, markUnread }
        : {
            ...chatBox.doors,
            markUnread,
            thread: { replies: view.threads, open: opener.open, onOpen: opener.onOpen, live },
          },
    [chatBox.doors, view.threads, opener, markUnread, live],
  );

  // Note that a first launch under way or failed is said by its boot line alone, as an agent's log says it, so no end line
  // reads a failed boot as an agent that never started.
  const ended =
    transcript.pages === 0 || standing.working || bootHolds(transcript.boot?.phase)
      ? undefined
      : endLineParts(standing.status, standing.failure, starter, continuable, transcript.hostLost);

  const before = chat?.before;

  // Note that a page the service refused comes back as its answer, not as an error, and offers Retry all the same (`olderAskedHere`), but only while the chat still begins where it was asked, since Retry reads the page below the cursor now.
  const olderFailed =
    olderAskedHere(
      { pending: olderOut, threw: olderErred, answer: olderAnswer, of: olderAsked },
      before === undefined ? undefined : { agentId: agent.id, before },
    ) === OLDER_READ.FAILED;

  /** Reads the page before the oldest message read, as the reader nears the top or presses Retry. */
  const onOlder = before === undefined ? undefined : () => readOlder({ agentId: agent.id, before });
  // Note that the page before a cursor is read once, as the reader nears the top: an ask for it out,
  // answered, or refused stands until the cursor moves past it or Retry asks again, so nearing the top
  // again while it is out asks nothing more.
  const onNearTop = olderAsked?.before === before ? undefined : onOlder;

  // Note that the reader's own Chief of Staff's chat is headed by what setup is left, as its first item, which scrolls with it,
  // and its box takes the caret at ⌘N.
  const chief = isOwnChiefOfStaff(agent, control.me);
  const chiefBox = useChiefBox(agent, control.models, control.modelsFailed);
  const boxRef = useRef<HTMLDivElement>(null);
  useChiefComposerAsks(boxRef, chief && shown);
  const phone = usePhoneRoom();

  // The messages drawn opening a run of their own while the chat stands, which keep their heads (`messageRowsOf`).
  const headed = useRef(new Set<string>());

  const rows = useMemo(
    () =>
      chatRowsOf(
        before === undefined,
        chief,
        view.top,
        chat?.gaps ?? NO_GAPS,
        headed.current,
        sendingRowsOf(composer.sent, view.sending.channel),
      ),
    [before, chief, view.top, chat?.gaps, composer.sent, view.sending],
  );

  const keys = useMemo(() => rows.map((row) => row.key), [rows]);
  const ownLast = ownLastOf(rows, control.me);
  const newKey = newKeyOf(rows, newAfter, newOverOwn ? undefined : control.me);
  const finding = useFindOpen();
  const findRows = useMemo(() => (finding ? rows.map(findRowOf) : NO_FIND_ROWS), [finding, rows]);
  useVirtualFind({ root: list, rows: findRows, handle: rowsHandle, findable: keys.length > 0 });
  const rowClassOf = useChatRowClass(rows, newKey);
  const asks = approvals.asks;

  // Note that a row of a Manager's ask asks for the thread its message stands in, root or reply, which opens beside the chat once the message is read.
  const asked = useMessageAsked(agent.id);

  // Note that a reply the chat's own page does not hold is found in its thread by the reader's threads, which hold each one's root and latest replies.
  const readerThreads = heldValue(useHeld(managerThreadsQuery(control.me)))?.threads;

  // Note that a message the chat cannot place, as a link to an old reply names one alone, is read for through the thread it stands in, which the service finds by the message (`MANAGER_CHAT_THREAD_READ`), so the chat beside it reads none of its own pages for a reply it never holds.
  const sought = asked?.messageId;

  const unplaced =
    sought !== undefined &&
    chatMessageLanding(view, sought, (id) => threadRootOf(readerThreads, agent.id, id)).kind ===
      CHAT_LANDING.UNREAD;

  const soughtRead = useHeld(managerChatThreadQuery(agent.id, unplaced ? sought : undefined));
  const soughtRoot = unplaced ? rootOfThreadRead(heldValue(soughtRead)) : undefined;

  const rootOf = useCallback(
    (messageId: string) =>
      threadRootOf(readerThreads, agent.id, messageId) ??
      (messageId === sought && soughtRoot !== sought ? soughtRoot : undefined),
    [readerThreads, agent.id, sought, soughtRoot],
  );

  // Note that a message the chat cannot place waits on its thread's read before the chat says it gone.
  const soughtOut = unplaced && soughtRead.standing === HELD_STANDING.NEVER;

  // Note that a thread's read that answered with no message names no thread the message stands in.
  const soughtGone = unplaced && heldValue(soughtRead) !== undefined && soughtRoot === undefined;

  // Note that the chat's older pages are read for a message only once its thread's read says it stands in the chat itself, or could not say.
  const seeksInChat =
    !unplaced || soughtRoot === sought || soughtRead.standing === HELD_STANDING.NEVER_FAILED;

  const askedLanding =
    asked?.thread === true ? chatMessageLanding(view, asked.messageId, rootOf) : undefined;

  const askedRoot =
    askedLanding?.kind === CHAT_LANDING.THREAD
      ? askedLanding.root
      : askedLanding?.kind === CHAT_LANDING.CHAT
        ? asked?.messageId
        : undefined;

  const openAsked = useSteadyDoor((thread: string) => opener?.onOpen(thread));
  useEffect(() => {
    if (askedRoot !== undefined) openAsked(askedRoot);
  }, [asked?.ask, askedRoot, openAsked]);

  // A link to a message of the chat lands on it once read, older pages read for it: on its row in the chat,
  // or, for a reply that stands in its thread alone, in the thread's tab, which the chat opens beside it to land there.
  const toast = useToast();
  const rowKeys = useMemo(() => rowKeysById(rows), [rows]);

  useMessageReveal({
    agentId: agent.id,
    shown,
    caughtUp: chat !== undefined,
    // Note that a message its thread's read answered without, as one deleted, is settled as gone rather than read for page by page.
    whole: (before === undefined && !soughtOut) || soughtGone,
    olderFailed,
    loadOlder: () => (seeksInChat ? onNearTop?.() : undefined),
    pages: chat?.messages.length ?? 0,
    // Note that the chat is followed as it is written, so a message read whole and not found is gone.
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

      if (landing.kind !== CHAT_LANDING.THREAD || opener === undefined) return false;
      opener.onOpen(landing.root);

      return true;
    },
    gone: () =>
      toast({
        replayUnmasked: true,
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

  // Note that the working line says a phase in its own words only where the turn is neither starting nor working, so a send reads as the Manager at work at once.
  const phase =
    standing.phase === WORKING_PHASE.STARTING || standing.phase === WORKING_PHASE.WORKING
      ? undefined
      : workingLineWords(standing.phase, standing.waitsUntil);

  const turnLine = managerWorkingLine(view, {
    working: standing.working,
    name,
    waiting: approvals.waiting,
    phase,
  });

  // A first launch under way, as while its workspace's drive is built, or failed, is said after the messages as an agent's log says it,
  // its Retry offered where the reader may message the Manager. Note that it stands in the working line's place, because the summary
  // reads as starting while the first message waits for the launch, and the line would say the Manager works through the build.
  const bootLine = bootLineOf(transcript.boot, undefined);
  const workingLine = bootLine === undefined ? turnLine : undefined;

  // What stands after the messages is drawn inside the last of them, as an agent's log draws it, so the run measures it with the row and keeps to it.
  const trailing =
    workingLine === undefined &&
    bootLine === undefined &&
    asks.length === 0 &&
    ended === undefined &&
    endTrail === undefined ? null : (
      <>
        {asks.length === 0 ? null : (
          // Note that only the foot's calls offer the answers, since the same call drawn in the turn's work Show work opens would offer them twice.
          <ApprovalsProvider asks={asks}>
            <div className="agent-loose-approvals flex flex-col">
              {asks.map((ask) => (
                <ToolCallView key={ask.approval.id} part={heldCallPart(ask.approval)} />
              ))}
            </div>
          </ApprovalsProvider>
        )}
        {bootLine === undefined ? null : (
          <AgentBootLine
            line={bootLine}
            machine={agent.machine ?? AGENT_MACHINE.VERCEL}
            host={agent.mac}
            retry={starter === undefined ? agent.id : undefined}
          />
        )}
        {workingLine === undefined ? null : (
          <ChatWorkingLine
            line={workingLine}
            face={agent.face}
            toggle={liveWork}
            work={() => <TurnWorkRows parts={view.live} moving delegation={delegation} />}
          />
        )}
        {ended === undefined && endTrail === undefined ? null : (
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
            {endTrail}
          </div>
        )}
      </>
    );

  /** One row of the log, as its kind draws it. */
  const drawRow = (row: ChatRow): ReactNode => {
    if (row.kind === CHAT_ROW.SETUP)
      return <ChiefSetupCards agent={agent} models={control.models} />;

    if (row.kind === CHAT_ROW.SENDING) {
      return <SendingLine line={row.line} place={row.place} readerId={control.me} />;
    }

    if (row.kind === CHAT_ROW.RULE) return <ThreadRule count={row.count} />;

    if (row.kind === CHAT_ROW.GAP) return <ChatGap agentId={agent.id} gap={row.gap} />;

    // Note that the chat's own log lays no answer, which a thread's alone lays (`threadRowsOf`).
    if (row.kind === CHAT_ROW.ANSWER || row.kind === CHAT_ROW.RESOLVED) return null;

    // Note that the message under New opens a run of its own, under its sender's name, as a channel heads the first message past its New line.
    return row.key === newKey ? (
      <>
        <NewMessagesRule />
        {drawLine({ ...row.line, place: { ...row.line.place, opens: true } }, doors)}
      </>
    ) : (
      drawLine(row.line, doors)
    );
  };

  const log = (() => {
    if (read.standing === HELD_STANDING.NEVER_FAILED) {
      return (
        <TranscriptReadFailed
          failedWith={read.cause}
          agentId={agent.id}
          onRetry={() => retryChat({ agentId: agent.id })}
          centered
        />
      );
    }

    if (chat === undefined) return <ManagerChatSkeleton />;

    return (
      <Conversation
        list={list}
        onNearTop={onNearTop}
        older={before !== undefined}
        place={place}
        overEnd={appsRoom}
      >
        {olderFailed && onOlder !== undefined ? <OlderReadFailed onRetry={onOlder} /> : null}
        <ConversationContent align={CONVERSATION_ALIGN.END}>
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

              // Note that a chat with no row yet, as a new Manager's while its first turn runs, draws what stands after the messages as its one row, so it keeps the run's gutter and its room at the end as it does under a message.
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
    <AgentTabFrame label={name}>
      <AgentPicturesProvider value={pictures}>
        <UndeliveredLines value={marks}>
          {log}
          <AgentTabFoot>
            <ThreadsDock threads={threads} />
            {/* Note that the apps the Manager's computer calls use float over the chat's end as over an agent's log, their calls themselves staying in the turn's work. */}
            <CallPlaceProvider owner={macOwner} route={callRoute}>
              <ComputerDock
                agentId={agent.id}
                messages={dockLines}
                working={standing.working}
                onRoom={setAppsRoom}
              />
            </CallPlaceProvider>
            {/* Note that the models' failed read is said over the box rather than atop the chat, because the chat's start is drawn only once every older page is read. */}
            {chief ? <ChiefModelsUnread box={chiefBox} read={control.readModels} /> : null}
            {/* Note that the box lays nothing out: it only holds the field ⌘N hands the caret (`chief-composer.ts`). */}
            <div className="manager-chat-box contents" ref={boxRef}>
              {chatBox.dock({
                box,
                approvalsWaiting: approvals.waiting,
                transcript,
                queue: { controls: true, working: standing.working, editing: queueEditing },
                sendable: !chief || chiefBox.sendable,
                // Note that on a phone the Chief of Staff's box leaves the caret alone as it mounts, because a field typed in puts its places bar away (`mobile-bar.tsx`).
                takesFocus: !(chief && phone),
              })}
            </div>
          </AgentTabFoot>
        </UndeliveredLines>
      </AgentPicturesProvider>
    </AgentTabFrame>
  );
}

/** A thread the reader's threads read does not hold, which stands nothing new. */
const NOT_IN_THREADS = { mark: { unread: false, readThrough: null }, replies: [] } as const;

/** A thread's message as New weighs it (`@repo/features/new-line-model`). */
function threadLineMessage(
  message: ManagerChatLiveMessage,
  readerId: string | undefined,
): NewLineMessage {
  const { id, createdAt, authorUserId } = message;

  return { id, at: createdAt, own: readerId !== undefined && authorUserId === readerId };
}

/** The reader's mark of a thread as a card's press opened its tab, which that press reads, and the door that lets its holder go of it once the tab took it, so the tab drawn again later weighs the mark it then finds. */
export interface ThreadOpening {
  readonly mark: NewLineMark;
  readonly taken: () => void;
}

/** What a thread's tab weighs its New by: the thread, the reader, whether the tab stands shown, the thread's root and replies as the chat holds them, oldest first, and the mark it was opened on, where the press that opened it read it. */
interface ThreadNewLooking {
  readonly agentId: string;
  readonly root: string;
  readonly readerId: string | undefined;
  readonly shown: boolean;
  readonly rootLine: ManagerChatLine | undefined;
  readonly replies: readonly ManagerChatLine[];
  readonly opened: ThreadOpening | undefined;
}

/**
 * The id of the reply a thread's tab stands New over: the first reply
 * someone else wrote past the reader's own mark of the thread (`thread_read`,
 * as the threads read carries it, or as it stood as a card's press opened
 * the tab, `opened`, since that press reads it, for that stay alone), or the first of theirs
 * where the thread holds no mark of its own, as it stood the first time the
 * tab was shown with the thread drawn and its mark read; never its root
 * (`paneNewLineOf`). It weighs every reply the chat or the threads read
 * holds, so one the threads read delivers first still takes New, which
 * stands over it once the chat draws it. It holds there while the tab stays
 * shown, so the tab's own looks moving the mark (`useManagerThreadLooks`)
 * leave it, and a reply landing meanwhile stands under it, as Slack's New
 * line stands; the tab shown again weighs it afresh. None where nothing
 * stood new, or the threads read does not hold the thread.
 */
function useThreadNewLine({
  agentId,
  root,
  readerId,
  shown,
  rootLine,
  replies,
  opened,
}: ThreadNewLooking): string | undefined {
  const { data: held } = useQuery({
    ...managerThreadsQuery(readerId),
    select: (page) => {
      const thread = page.threads.find((each) => each.agentId === agentId && each.rootId === root);

      return thread === undefined
        ? NOT_IN_THREADS
        : {
            mark: { unread: thread.unread, readThrough: thread.readThrough },
            replies: [...thread.askedEarlier, ...thread.replies],
          };
    },
  });

  // Note that each stay on the tab holds its own line, so one shown again weighs New afresh, by the threads read's mark alone, since the press's mark stood for the stay it opened, which keeps it as the tab mounts.
  const [stay, setStay] = useState(() => ({ shown, holds: newLineHolds(), opened: opened?.mark }));

  if (stay.shown !== shown) setStay({ shown, holds: newLineHolds(), opened: undefined });

  // Note that the press's mark is let go once the tab keeps it, so the tab drawn again, as its strip's press brings it back, weighs the mark the threads read then holds.
  const takenOpening = opened?.taken;
  useEffect(() => {
    takenOpening?.();
  }, [takenOpening]);

  const lines = replies.map((reply) => threadLineMessage(reply.message, readerId));
  const mark = stay.opened ?? held?.mark;

  // Note that the replies the threads read holds are weighed beside the chat's, since it may deliver one the chat has yet to.
  const delivered = (held?.replies ?? NOT_IN_THREADS.replies).map((reply) =>
    threadLineMessage(reply, readerId),
  );

  // Note that the line is taken as the thread is first drawn with its mark read, before the tab's first look moves that mark.
  const line = stay.holds.line(
    root,
    shown && rootLine !== undefined && mark !== undefined,
    mark === undefined ? null : paneNewLineOf([lines, delivered], mark),
  );

  const at = newLineAt(lines, line);

  return at === undefined ? undefined : replies[at]?.message.id;
}

/** What a thread's box draws of what the Manager has cost and what its model holds: nothing, since a reply is no turn of its own. */
const THREAD_USAGE = {
  usage: undefined,
  payer: undefined,
  payerSubscriptionId: undefined,
  context: undefined,
} as const;

/** What a thread's tab says once the message it stood on is gone from the chat. */
const THREAD_GONE_WORDS = THREAD_WORDS.GONE;

/** What a thread's box asks for and calls its field. */
const THREAD_BOX_WORDS: ComposerWords = {
  placeholder: THREAD_WORDS.BOX,
  label: THREAD_WORDS.BOX,
  send: BUTTON.SEND,
};

/**
 * One thread of a Manager's chat, as its tab in the page's side panel
 * draws it: the message it stands on (`root`), the replies under a rule
 * that counts them, the reader's on their way after them, and the chat's
 * own composer at its foot, which sends the reader's words and files to the
 * chat as a reply in the thread. Note that the box leaves out what acts on
 * the Manager itself rather than on the reply (`threadReplyBox`): Stop, the
 * queue, the model chip with its cost and permission mode, `/clear`, the
 * MCP servers, and the Cloud and Ports chips; and Talk, since a call's lines
 * land in the chat rather than the thread.
 */
export function ManagerThreadTab({
  agent,
  control,
  shown,
  root,
  onOpenTarget,
  cards,
  onGone,
  place,
  opened,
  takesFocus = true,
}: Omit<ManagerChatTabDoors, "threads"> & {
  /** The message the thread stands on, by its id. */
  root: string;
  /** The reader's mark of the thread as a card's press opened the tab, which that press reads, and New stands by for the stay it opened; none where nothing read it on opening, and the threads read's mark stands. */
  opened?: ThreadOpening | undefined;
  /** Hears that the root is gone from the chat, read to its start, where the thread's holder lets it go rather than saying so; none where the tab says it. */
  onGone?: (() => void) | undefined;
  /** Where the thread's holder keeps it scrolled across its openings; none where it opens at its end each time. */
  place?: ConversationPlace | undefined;
  /** Whether its box takes the caret as it opens, as a thread the reader opens does; not one standing again as its page opens, whose chat's box takes it. */
  takesFocus?: boolean | undefined;
}): ReactNode {
  const chatBox = useManagerChatBox({ agent, control, shown, onOpenTarget, cards, thread: root });
  const { read, threadRead, chat, composer, box, pictures, marks, view, drawLine, doors } = chatBox;
  const { mutate: retryChat } = useMutation(managerChatRetryMutation());
  const { mutate: retryThread } = useMutation(managerChatThreadRetryMutation());

  const {
    mutate: readOlder,
    isError: olderErred,
    isPending: olderOut,
    variables: olderAsked,
    data: olderAnswer,
  } = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER));

  const list = useRef<HTMLDivElement>(null);
  const rowsHandle = useRef<VirtualRowsHandle>(null);
  // The place at the log's end where the box holding an ask waiting on the reader stands whole, its options over its field, so it scrolls with the thread and nothing of it stays docked.
  const [askAt, setAskAt] = useState<HTMLElement | null>(null);
  // The Manager's asks, whose answers given in the Inbox stand among the thread's lines.
  const chatAsks = useChatAsks();
  const threadAsks = heldValue(threadRead)?.asks;

  // Note that the thread's own read carries the asks on its messages, an answered one aged out of the Inbox's feed among them, which the tab lays among its replies beside the chat's.
  const asks = useMemo(
    () => withThreadAsks(chatAsks, threadAsks, agent.id),
    [chatAsks, threadAsks, agent.id],
  );

  // The message the thread stands on, as the chat or the thread's own read holds it: a reply's root never stands among its replies.
  const rootLine = view.top.find(
    (line) => line.message.id === root && line.message.threadRoot === null,
  );

  // Note that the thread is drawn once its own read reaches its root, its older pages read for it a page at a time before any of it is drawn, so no reply lands above one drawn and the chat beside it reads nothing for it; where that read never answered, a chat holding the root and its replies, as one read with its replies among its messages does, draws it.
  const thread = heldValue(threadRead);
  const before = thread?.before;
  // The page the thread reads next: inside its newest gap of replies first, else below the oldest held.
  const next = thread?.gaps?.[0]?.above ?? before;

  // Note that a read the service did not answer comes back as its answer, not as an error, and offers Retry all the same, but only while it is still the page the thread reads next, so a read a newer page passed never stops the reveal reading on (`olderAskedHere`).
  const olderFailed =
    olderAskedHere(
      { pending: olderOut, threw: olderErred, answer: olderAnswer, of: olderAsked },
      next === undefined ? undefined : { agentId: agent.id, root, before: next },
    ) === OLDER_READ.FAILED;

  // Note that the thread's read carries its root on every page, so a thread is drawn as soon as it answers, its root over its newest replies, and the replies between are read as the reader reaches them (`ThreadGap`).
  const reached = thread !== undefined;
  const threadFailed = threadRead.standing === HELD_STANDING.NEVER_FAILED;

  // Note that a chat holding the root alone, as one read by its own messages does, says nothing of its replies, so a thread whose read failed says so unless the chat holds its replies or its summary counts none.
  const chatHoldsThread =
    (view.threads.get(root)?.length ?? 0) > 0 || rootLine?.message.thread?.count === 0;

  const ready = reached || (threadFailed && rootLine !== undefined && chatHoldsThread);

  // Note that a thread whose read answered without its root is gone, which a holder that lets the thread go hears once.
  const gone = chat !== undefined && ready && rootLine === undefined;
  useEffect(() => {
    if (gone) onGone?.();
  }, [gone]);

  // Note that the replies older than the newest page read stand between the root and those held, a gap of their own read on the reader's move.
  const gaps = useMemo(
    () =>
      before === undefined || rootLine === undefined
        ? (thread?.gaps ?? NO_GAPS)
        : [...(thread?.gaps ?? NO_GAPS), { above: before, below: rootLine.message.seq }],
    [thread?.gaps, before, rootLine],
  );

  const rows = useMemo(
    () =>
      rootLine === undefined
        ? NO_ROWS
        : threadRowsOf(
            // Note that the root stands alone in the tab, under its sender's name.
            { ...rootLine, place: CHAT_RUN_ALONE },
            view.threads.get(root) ?? NO_LINES,
            asks,
            sendingRowsOf(composer.sent, view.sending.channel),
            gaps,
          ),
    [rootLine, view.threads, root, asks, composer.sent, view.sending, gaps],
  );

  const keys = useMemo(() => rows.map((row) => row.key), [rows]);
  // The thread's messages by id, its root first, any of which may carry the ask its box holds.
  const replies = view.threads.get(root);
  // Note that the reader's own mark of the thread moves as they look at it here, so the Inbox reads it read once they read it.
  useManagerThreadLooks({
    agentId: agent.id,
    root,
    readerId: control.me,
    // Note that the thread is looked at only once its replies are drawn, so opening it before they land marks nothing read.
    shown: shown && ready && rootLine !== undefined,
    newestAt: replies?.at(-1)?.message.createdAt ?? rootLine?.message.createdAt,
  });

  const threadIds = useMemo(
    () => [root, ...(replies ?? NO_LINES).map((line) => line.message.id)],
    [root, replies],
  );

  const newId = useThreadNewLine({
    agentId: agent.id,
    root,
    readerId: control.me,
    shown: shown && ready,
    rootLine,
    replies: replies ?? NO_LINES,
    opened,
  });

  const newKey =
    newId === undefined
      ? undefined
      : rows.find((row) => row.kind === CHAT_ROW.MESSAGE && row.line.message.id === newId)?.key;

  const ownLast = ownLastOf(rows, control.me);
  const finding = useFindOpen();
  const findRows = useMemo(() => (finding ? rows.map(findRowOf) : NO_FIND_ROWS), [finding, rows]);
  useVirtualFind({ root: list, rows: findRows, handle: rowsHandle, findable: keys.length > 0 });
  const rowClassOf = useChatRowClass(rows, newKey);

  // Note that a link to a reply is the chat's to find, which opens its thread here to land on it, so the thread never says one gone.
  const replyKeys = useMemo(() => rowKeysById(rows, root), [rows, root]);

  // Note that a link names a reply the thread has not read yet, inside its gap of earlier replies, so the link reads them, a page at a time, as the reader asked for it.
  useMessageReveal({
    agentId: agent.id,
    shown,
    caughtUp: rootLine !== undefined && ready,
    whole: before === undefined && (thread?.gaps?.length ?? 0) === 0,
    olderFailed,
    // Note that a reply may stand in a gap between pages read as well as under them, so the newest gap is read first, then the replies under the oldest held.
    loadOlder: () => {
      // Note that one read of a page stands out at a time, so the reveal drawn again while it is out asks nothing more.
      if (next === undefined || (olderOut && olderAsked?.before === next)) return;
      readOlder({ agentId: agent.id, root, before: next });
    },
    pages: thread?.messages.length ?? 0,
    settled: false,
    drawn: (messageId) => replyKeys.has(messageId),
    bringIn: (messageId, then) => {
      const key = replyKeys.get(messageId);

      return key !== undefined && (rowsHandle.current?.bringIn(key, then) ?? false);
    },
    gone: NOTHING,
  });

  /** One row of the thread, as its kind draws it. */
  const drawRow = (row: ChatRow): ReactNode => {
    if (row.kind === CHAT_ROW.SENDING) {
      return <SendingLine line={row.line} place={row.place} readerId={control.me} />;
    }

    if (row.kind === CHAT_ROW.RULE)
      return <ThreadAskRule agentId={agent.id} count={row.count} messages={threadIds} />;

    // Note that a thread's log lays no setup, and its gaps are its own read's.
    if (row.kind === CHAT_ROW.SETUP) return null;

    if (row.kind === CHAT_ROW.GAP)
      return <ThreadGap agentId={agent.id} root={root} gap={row.gap} />;

    if (row.kind === CHAT_ROW.ANSWER) {
      return asks === undefined ? null : (
        <AskAnswerMessage
          item={row.item}
          message={row.message}
          images={asks.inbox.images}
          onView={undefined}
        />
      );
    }

    if (row.kind === CHAT_ROW.RESOLVED) {
      return asks === undefined ? null : (
        <AskResolvedMessage item={row.item} resolve={row.resolve} images={asks.inbox.images} />
      );
    }

    // Note that the reply under New opens a run of its own, under its sender's name, as the chat's own New does.
    return row.key === newKey ? (
      <>
        <NewMessagesRule />
        {drawLine({ ...row.line, place: { ...row.line.place, opens: true } }, doors)}
      </>
    ) : (
      drawLine(row.line, doors)
    );
  };

  // Note that the thread's words stand once its chat is read and its own read reached its root, and Reply mounts over them only then.
  const logDrawn = ready && rootLine !== undefined;
  // Note that the ask's box stays drawn as the log lands, so the words it quotes from are a scope of their own once the log stands, which its Reply binds to anew.
  const askScope = logDrawn ? list : NO_SCOPE;

  const log =
    read.standing === HELD_STANDING.NEVER_FAILED ? (
      <TranscriptReadFailed
        failedWith={read.cause}
        agentId={agent.id}
        onRetry={() => retryChat({ agentId: agent.id })}
        centered
      />
    ) : threadFailed && !ready ? (
      // Note that a thread read apart from its chat that never answered says so with Retry, as the chat does.
      <TranscriptReadFailed
        failedWith={threadRead.cause}
        agentId={agent.id}
        onRetry={() => retryThread({ agentId: agent.id, root })}
        centered
      />
    ) : !ready || (chat === undefined && rootLine === undefined) ? (
      <ManagerThreadSkeleton />
    ) : rootLine === undefined ? (
      // A root gone from the chat, as a rewind drops one, takes its thread with it.
      <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}>
        {THREAD_GONE_WORDS}
      </EmptyState>
    ) : (
      <Conversation list={list} place={place}>
        <ConversationContent>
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

              return row === undefined ? null : drawRow(row);
            }}
          </ConversationRows>
          <div ref={setAskAt} className="manager-thread-ask" />
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    );

  return (
    <ManagerAsksProvider value={asks}>
      <AgentTabFrame label={TAB_WORDS.THREAD}>
        <AgentPicturesProvider value={pictures}>
          <UndeliveredLines value={marks}>
            {log}
            <AgentTabFoot>
              {/* Note that while an ask waits on the reader, its box, the Inbox's, stands after the thread's last message rather than here, once the log is drawn. */}
              <ChatThreadBox
                messages={threadIds}
                shown={shown}
                agent={agent}
                replyScope={askScope}
                inThread={composer.sendWords}
                askAt={logDrawn ? askAt : undefined}
                chatBox={chatBox.dock({
                  box: threadReplyBox(box),
                  approvalsWaiting: chatBox.approvals.waiting,
                  transcript: THREAD_USAGE,
                  queue: undefined,
                  wording: THREAD_BOX_WORDS,
                  talks: false,
                  inThread: true,
                  replyScope: logDrawn ? list : undefined,
                  takesFocus,
                })}
              />
            </AgentTabFoot>
          </UndeliveredLines>
        </AgentPicturesProvider>
      </AgentTabFrame>
    </ManagerAsksProvider>
  );
}

/**
 * A Manager thread's box away from its chat, as the Inbox feed's card draws
 * it under the thread's latest replies (`inbox-feed.tsx`): the thread's own
 * box (`threadReplyBox`), the chat's composer replying in the thread, or the
 * Inbox's box while an ask of the thread waits on the reader
 * (`ChatThreadBox`), so a reply or an answer there is the thread tab's. Its
 * replies on their way and refused stand over it as the tab stands them,
 * faded over "Not sent" with Retry and Delete (`SendingLine`). It reads
 * no transcript while `shown` is off, since a card draws no turn's work.
 */
export function ManagerThreadBox({
  agent,
  control,
  shown,
  root,
  messages,
  replyScope,
  landed,
}: {
  agent: AgentSummary;
  control: AgentsControl;
  shown: boolean;
  /** The message the thread stands on, by its id. */
  root: string;
  /** The thread's messages the card holds by id, its root first, any of which may carry the ask its box holds. */
  messages: readonly string[];
  /** The card whose words the box stands Reply over, quoting them in. */
  replyScope: RefObject<HTMLElement | null>;
  /** The keys of the messages the card draws, whose lines on their way it draws as their rows alone. */
  landed: ReadonlySet<string>;
}): ReactNode {
  const chatBox = useManagerChatBox({
    agent,
    control,
    shown,
    thread: root,
    onOpenTarget: undefined,
    cards: undefined,
  });

  return (
    <AgentPicturesProvider value={chatBox.pictures}>
      <UndeliveredLines value={chatBox.marks}>
        {/* Note that the reader's replies on their way and refused stand over the box, a refused one with Retry and Delete, as the thread's tab stands them after its replies. */}
        {/* Note that a reply the card already draws as its row stands there alone, though the chat read has not let its line go yet. */}
        {chatBox.composer.sent.flatMap((line) =>
          landed.has(line.clientKey)
            ? []
            : [
                <SendingLine
                  key={line.clientKey}
                  line={line}
                  place={CHAT_RUN_ALONE}
                  readerId={control.me}
                />,
              ],
        )}
        {/* Note that the composer alone is marked as its card's box part, so the feed holds the reader's place on it while a reply on its way above it lands as its message (`useNewAbove`). */}
        <div data-place-part="box">
          <ChatThreadBox
            messages={messages}
            shown={false}
            agent={agent}
            replyScope={replyScope}
            inThread={chatBox.composer.sendWords}
            chatBox={chatBox.dock({
              box: threadReplyBox(chatBox.box),
              approvalsWaiting: chatBox.approvals.waiting,
              transcript: THREAD_USAGE,
              queue: undefined,
              wording: THREAD_BOX_WORDS,
              talks: false,
              inThread: true,
              replyScope,
              // Note that a card's box never takes the caret as it mounts near the screen, since the feed's keys step its cards.
              takesFocus: false,
            })}
          />
        </div>
      </UndeliveredLines>
    </AgentPicturesProvider>
  );
}
