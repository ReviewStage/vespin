import {
  type InboxKnownAsk,
  SETTLED_DID,
  SETTLED_SAID,
  type SettledSaid,
} from "@repo/features/inbox-list-model";
import { threadResolvedAsk } from "@repo/features/inbox-settled-asks";
import {
  answerCopyWords,
  answeredAsk,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  type InboxItem,
  type InboxMessage,
  type InboxSlackAuthor,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  type ChatAskQuiet,
  type ChatAskResolve,
  type ChatLineAnswer,
  chatLineSettled,
} from "@repo/features/manager-chat-ask";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatPinnedWords } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { MessageFileChip } from "@repo/features/message-files";
import type { CatalogModel } from "@repo/features/models-wire";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { TIME_LOOK } from "@repo/features/time-look";
import type { WriteVia } from "@repo/features/write-via";
import { ACT_KIND } from "@repo/host/acts";
import { MetaReasonWords, STATUS_TONE } from "@repo/ui";
import { type ComponentProps, type ReactNode, useCallback, useMemo } from "react";
import { askAct } from "../act.js";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { viaMarkOf } from "../app-marks.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { namedCloser, useMemberDirectory, usePerson } from "../member-directory.js";
import { Time } from "../time.js";
import {
  type AgentPictureDoor,
  AgentPicturesProvider,
  useAgentPictureDoor,
} from "./agent-pictures.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import { ChannelMessage } from "./channel-message.js";
import { useChatEditHistory } from "./chat-edit-history.js";
import {
  type ChatMarks,
  type ChatMessageActions,
  useChatMarkOffers,
  useMessageActions,
} from "./chat-message-actions.js";
import { ChatMessageBody } from "./chat-message-body.js";
import type { ChatRowActions } from "./chat-row-actions.js";
import type { EditHistory } from "./edit-history.js";
import { filesByName } from "./file-chips.js";
import { FoldedAsk, ThreadAnswer } from "./inbox-ask-controls.js";
import { MessageWords, useMessageFiles } from "./inbox-message.js";
import { InboxPictures } from "./inbox-pictures.js";
import { useChatAsks } from "./manager-chat-ask.js";
import { chatPinnedBy } from "./manager-chat-pins.js";
import { type ChatReactingAgent, ChatReactions } from "./manager-chat-reactions.js";
import { itemLaterSubject, type MessageLater, useMessageLaters } from "./message-later.js";
import { QuoteHolder } from "./message-preview-read.js";
import type { RawOffer } from "./raw-text-dialog.js";
import type { LaterMark } from "./reminder-mark.js";
import { ReplacementAsk } from "./replacement-ask.js";
import { REPLY_SCOPE } from "./reply-to-selection.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { useItemMarks } from "./use-item-thread.js";
import type { InboxImageReads } from "./use-task-inbox.js";

const NO_ANSWER: ChatLineAnswer = {};

export const FEED_WRITER = {
  AGENT: "agent",
  PERSON: "person",
} as const;

export type FeedWriter =
  | {
      readonly kind: typeof FEED_WRITER.AGENT;
      readonly subject: AgentSubject | undefined;
      readonly name: string;
      readonly face: ManagerFaceValue | undefined;
      readonly models: readonly CatalogModel[] | undefined;
      readonly onOpen: () => void;
    }
  | {
      readonly kind: typeof FEED_WRITER.PERSON;
      readonly who: { readonly userId: string; readonly name: string } | undefined;
      readonly slackAuthor?: InboxSlackAuthor | undefined;
      readonly via?: WriteVia | undefined;
    };

interface WriterParts {
  readonly avatar: ReactNode;
  readonly name: ReactNode;
}

export function AgentFace({
  face,
  subject,
  name,
}: {
  face: ManagerFaceValue | undefined;
  subject: AgentSubject | undefined;
  name: string;
}): React.JSX.Element {
  if (face !== undefined) return <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />;

  const actor: Actor = subject?.tile ?? {
    kind: ACTOR_KIND.AGENT,
    name,
    provider: undefined,
    state: ACTOR_STATE.REST,
  };

  return <ActorMark actor={actor} size={ACTOR_SIZE.CARD} />;
}

export function usePersonParts(
  who: { readonly userId: string; readonly name: string } | undefined,
  slackAuthor: InboxSlackAuthor | undefined,
): WriterParts {
  const person = usePerson(who, slackAuthor);

  return {
    avatar: <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />,
    name: <ActorRef actor={person} nameOnly byName />,
  };
}

function useWriterParts(writer: FeedWriter): WriterParts {
  const person = usePersonParts(
    writer.kind === FEED_WRITER.PERSON ? writer.who : undefined,
    writer.kind === FEED_WRITER.PERSON ? writer.slackAuthor : undefined,
  );

  if (writer.kind === FEED_WRITER.PERSON) return person;
  const { subject, models, onOpen, face } = writer;

  if (subject === undefined) {
    return {
      avatar: <AgentFace face={face} subject={subject} name={writer.name} />,
      name: writer.name,
    };
  }

  const worn = { ...subject, tile: withFace(subject.tile, face) };

  return {
    avatar: (
      <AgentActorRef
        subject={worn}
        models={models}
        onOpen={onOpen}
        size={ACTOR_SIZE.CARD}
        faceOnly
      />
    ),
    name: <AgentActorRef subject={subject} models={models} onOpen={onOpen} nameOnly />,
  };
}

function withFace(tile: Actor, face: ManagerFaceValue | undefined): Actor {
  return face === undefined || tile.kind !== ACTOR_KIND.AGENT ? tile : { ...tile, face };
}

export function FeedMessage({
  messageId,
  writer,
  at,
  continues = false,
  edited = false,
  editing = false,
  history,
  later,
  pinned,
  pinnedBy,
  actions,
  under,
  settled,
  children,
}: {
  messageId: string;
  writer: FeedWriter;
  at: number;
  settled?: SettledSaid | undefined;
  continues?: boolean | undefined;
  edited?: boolean | undefined;
  editing?: boolean | undefined;
  history?: EditHistory | undefined;
  later?: LaterMark | undefined;
  pinned?: string | undefined;
  pinnedBy?: ReactNode;
  actions: ChatMessageActions;
  under?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const { avatar, name } = useWriterParts(writer);

  return (
    <>
      <ChannelMessage
        messageId={messageId}
        avatar={avatar}
        name={name}
        via={writer.kind === FEED_WRITER.PERSON ? viaMarkOf(writer.via) : undefined}
        at={<Time at={at} look={TIME_LOOK.DAY} />}
        sentAt={at}
        continues={continues}
        settled={settled}
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
        under={under}
        edited={edited}
        editing={editing}
        history={history}
        later={later}
        pinned={pinned}
        pinnedBy={pinnedBy}
      >
        <div className="contents" {...{ [REPLY_SCOPE]: "" }}>
          {children}
        </div>
      </ChannelMessage>
      {actions.menu}
    </>
  );
}

function inboxRaw(agentId: string, message: InboxMessage): RawOffer {
  return {
    text: message.text,
    ask: message,
    versions: { agentId, message: { id: message.id, editedAt: null } },
    createdBy:
      message.author === INBOX_MESSAGE_AUTHOR.AGENT
        ? { agentId, messageId: message.id }
        : undefined,
  };
}

function copiedWords(item: InboxItem, message: InboxMessage): string {
  const { answers } = message;

  return answers === undefined
    ? message.text
    : answerCopyWords(threadAnswered(item.thread ?? [], answers), message.text);
}

export interface ItemMarking {
  readonly marksOf: (messageId: string) => ChatMarks | undefined;
  readonly agent: ChatReactingAgent;
}

interface MarkedAnswer {
  readonly marks: ChatMarks;
  readonly agent: ChatReactingAgent;
}

export function AskAnswerMessage({
  item,
  message,
  images,
  onView,
  onRemoveDue,
  continues = false,
  settled,
  resolvedAsk,
  stored = true,
  marked,
}: {
  item: InboxItem;
  message: InboxMessage;
  images: InboxImageReads;
  settled?: SettledSaid | undefined;
  resolvedAsk?: InboxKnownAsk | undefined;
  stored?: boolean | undefined;
  onRemoveDue?: (() => void) | undefined;
  continues?: boolean | undefined;
  onView: (() => void) | undefined;
  marked?: MarkedAnswer | undefined;
}): React.JSX.Element {
  const { chips } = useMessageFiles(item.id, message, images);
  const laters = useMessageLaters();
  const later = stored ? laters(itemLaterSubject(item.id, message.id)) : undefined;
  const marks = marked?.marks;
  const offered = useChatMarkOffers(marks?.message, marks?.react, marks?.pin);

  const actions = useMessageActions({
    words: copiedWords(item, message),
    files: filesByName(chips),
    raw: inboxRaw(item.agentId, message),
    onThread: onView,
    link: {
      kind: LINK_DESTINATION.INBOX_ITEM,
      itemId: item.id,
      ...(stored && { messageId: message.id }),
    },
    forwards: stored ? { agentId: item.agentId, messageId: message.id } : undefined,
    later,
    removeDue: onRemoveDue,
    ...offered,
  });

  const words = (
    <MessageWords agentId={item.agentId} itemId={item.id} message={message} images={images} />
  );

  return (
    <InboxPictures itemId={item.id} control={images}>
      <FeedMessage
        messageId={message.id}
        writer={{
          kind: FEED_WRITER.PERSON,
          who: message.member,
          slackAuthor: message.slackAuthor,
          via: message.via,
        }}
        at={message.createdAt}
        continues={continues}
        settled={settled}
        later={later?.mark}
        pinned={marks === undefined ? undefined : chatPinnedWords(marks.message)}
        pinnedBy={marks === undefined ? undefined : chatPinnedBy(marks.message)}
        actions={actions}
        under={marked === undefined ? undefined : <ItemMarks marks={marks} agent={marked.agent} />}
      >
        {resolvedAsk === undefined ? (
          <ThreadAnswer thread={item.thread ?? []} answers={message.answers} title={item.title} />
        ) : (
          <FoldedAsk ask={resolvedAsk} title={item.title} />
        )}
        {words}
      </FeedMessage>
    </InboxPictures>
  );
}

function noteMarked(
  note: InboxMessage | undefined,
  marking: ItemMarking | undefined,
): MarkedAnswer | undefined {
  const marks = note === undefined ? undefined : marking?.marksOf(note.id);

  return marks === undefined || marking === undefined ? undefined : { marks, agent: marking.agent };
}

export function AskResolvedMessage({
  item,
  resolve,
  images,
  marking,
}: {
  item: InboxItem;
  resolve: ChatAskResolve;
  images: InboxImageReads;
  marking?: ItemMarking | undefined;
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const closer = namedCloser(resolve.closer, directory);

  const message: InboxMessage = resolve.note ?? {
    id: resolve.id,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    text: "",
    createdAt: resolve.at,
    ...(closer === undefined ? undefined : { member: closer }),
  };

  const resolvedAsk = threadResolvedAsk(item.thread ?? [], resolve.key);

  return (
    <AskAnswerMessage
      item={item}
      message={message}
      images={images}
      onView={undefined}
      settled={SETTLED_SAID.RESOLVED}
      resolvedAsk={resolvedAsk}
      stored={resolve.note !== undefined}
      marked={noteMarked(resolve.note, marking)}
    />
  );
}

export function PooledAskAnswer({
  agent,
  ...shown
}: Omit<ComponentProps<typeof AskAnswerMessage>, "marked"> & {
  agent: ChatReactingAgent;
}): React.JSX.Element {
  const marksOf = useItemMarks(shown.item.id, shown.item.agentId);

  return <AskAnswerMessage {...shown} marked={noteMarked(shown.message, { marksOf, agent })} />;
}

export function PooledAskResolved({
  agent,
  ...shown
}: Omit<ComponentProps<typeof AskResolvedMessage>, "marking"> & {
  agent: ChatReactingAgent;
}): React.JSX.Element {
  const marksOf = useItemMarks(shown.item.id, shown.item.agentId);

  return <AskResolvedMessage {...shown} marking={{ marksOf, agent }} />;
}

function AskedPictures({
  itemId,
  control,
  children,
}: {
  itemId: string | undefined;
  control: InboxImageReads | undefined;
  children: ReactNode;
}): React.JSX.Element {
  if (itemId === undefined || control === undefined) return <>{children}</>;

  return (
    <InboxPictures itemId={itemId} control={control}>
      {children}
    </InboxPictures>
  );
}

export function ChatRowAnswered({
  line,
  body,
  editor,
}: {
  line: ChatLineAnswer & { readonly message: ManagerChatLiveMessage };
  body: SentMessageBody;
  editor: ReactNode | undefined;
}): React.JSX.Element {
  const asks = useChatAsks();
  const answers = line.message.answers ?? undefined;

  if (editor !== undefined) {
    return (
      <>
        {body.files}
        {editor}
      </>
    );
  }

  if (answers === undefined) {
    const resolvedAsk =
      line.resolve === undefined
        ? undefined
        : threadResolvedAsk(line.askThread ?? [], line.resolve.key);

    if (resolvedAsk === undefined) {
      return (
        <>
          {body.files}
          {body.words}
        </>
      );
    }

    return (
      <>
        <AskedPictures itemId={line.askItem?.id} control={asks?.inbox.images}>
          <FoldedAsk ask={resolvedAsk} title={line.askItem?.title} />
        </AskedPictures>
        {body.words}
        {body.files}
      </>
    );
  }

  return (
    <>
      <AskedPictures itemId={line.askItem?.id} control={asks?.inbox.images}>
        <ThreadAnswer thread={line.askThread ?? []} answers={answers} title={line.askItem?.title} />
      </AskedPictures>
      {body.words}
      {body.files}
    </>
  );
}

export function AskQuietMessage({
  quiet,
  avatar,
  name,
}: {
  quiet: ChatAskQuiet;
  avatar: ReactNode;
  name: ReactNode;
}): React.JSX.Element {
  const actions = useMessageActions({ words: quiet.why ?? SETTLED_DID[quiet.said] });

  return (
    <>
      <ChannelMessage
        avatar={avatar}
        name={name}
        at={<Time at={quiet.at} look={TIME_LOOK.DAY} />}
        sentAt={quiet.at}
        settled={quiet.said}
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
      >
        {quiet.why === undefined ? null : <span className="wrap-anywhere">{quiet.why}</span>}
        <ReplacementAsk replacement={quiet.replacement} />
      </ChannelMessage>
      {actions.menu}
    </>
  );
}

export function FeedQuietMessage({
  quiet,
  writer,
}: {
  quiet: ChatAskQuiet;
  writer: FeedWriter;
}): React.JSX.Element {
  const { avatar, name } = useWriterParts(writer);

  return <AskQuietMessage quiet={quiet} avatar={avatar} name={name} />;
}

export interface ItemWriter {
  readonly subject: AgentSubject | undefined;
  readonly name: string;
  readonly face: ManagerFaceValue | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly onOpen: () => void;
}

function ItemMarks({
  marks,
  agent,
}: {
  marks: ChatMarks | undefined;
  agent: ChatReactingAgent;
}): ReactNode {
  return marks === undefined ? null : (
    <ChatReactions message={marks.message} react={marks.react} agent={agent} />
  );
}

export function HeldItemMessage({
  item,
  message,
  marks,
  agent,
  images,
  under,
  onView,
  onMarkUnread,
  later,
  continues = false,
  settled,
}: {
  item: InboxItem;
  message: InboxMessage;
  marks: ChatMarks | undefined;
  agent: ItemWriter;
  images: InboxImageReads;
  under?: ReactNode;
  onView: (() => void) | undefined;
  onMarkUnread: () => void;
  later?: MessageLater | undefined;
  continues?: boolean | undefined;
  settled?: SettledSaid | undefined;
}): React.JSX.Element {
  const byAgent = message.author === INBOX_MESSAGE_AUTHOR.AGENT;

  const { chips } = useMessageFiles(item.id, message, images);
  const offered = useChatMarkOffers(marks?.message, marks?.react, marks?.pin);

  const actions = useMessageActions({
    words: copiedWords(item, message),
    files: filesByName(chips),
    raw: inboxRaw(item.agentId, message),
    onThread: onView,
    link: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id, messageId: message.id },
    forwards: { agentId: item.agentId, messageId: message.id },
    onMarkUnread,
    later,
    ...offered,
  });

  const writer: FeedWriter = byAgent
    ? { kind: FEED_WRITER.AGENT, ...agent }
    : {
        kind: FEED_WRITER.PERSON,
        who: message.member,
        slackAuthor: message.slackAuthor,
        via: message.via,
      };

  return (
    <FeedMessage
      messageId={message.id}
      writer={writer}
      at={message.createdAt}
      continues={continues}
      settled={settled}
      later={later?.mark}
      pinned={marks === undefined ? undefined : chatPinnedWords(marks.message)}
      pinnedBy={marks === undefined ? undefined : chatPinnedBy(marks.message)}
      actions={actions}
      under={
        <>
          {under}
          <ItemMarks
            marks={marks}
            agent={{ agentId: item.agentId, face: agent.face, onOpen: agent.onOpen }}
          />
        </>
      }
    >
      <ThreadAnswer thread={item.thread ?? []} answers={message.answers} title={item.title} />
      <MessageWords agentId={item.agentId} itemId={item.id} message={message} images={images} />
    </FeedMessage>
  );
}

function useWriterChip(writer: FeedWriter): ReactNode {
  const person = usePerson(
    writer.kind === FEED_WRITER.PERSON ? writer.who : undefined,
    writer.kind === FEED_WRITER.PERSON ? writer.slackAuthor : undefined,
  );

  if (writer.kind === FEED_WRITER.PERSON) return <ActorRef actor={person} byName chip />;

  const { subject, models, onOpen } = writer;

  if (subject !== undefined) {
    return <AgentActorRef subject={subject} models={models} onOpen={onOpen} />;
  }

  const actor: Actor = {
    kind: ACTOR_KIND.AGENT,
    name: writer.name,
    provider: undefined,
    state: ACTOR_STATE.REST,
    face: writer.face,
  };

  return <ActorRef actor={actor} onOpen={onOpen} chip />;
}

export function ChatThreadMessage({
  agentId,
  message,
  answer = NO_ANSWER,
  writer,
  continues = false,
  later,
  actions,
  under,
}: {
  agentId: string;
  message: ManagerChatLiveMessage;
  answer?: ChatLineAnswer | undefined;
  writer: FeedWriter;
  continues?: boolean | undefined;
  later?: LaterMark | undefined;
  actions: ChatRowActions;
  under: ReactNode;
}): React.JSX.Element {
  const author = useWriterChip(writer);
  const history = useChatEditHistory(agentId, message, author);

  return (
    <ChatMessageBody agentId={agentId} message={message}>
      {(body) => (
        <FeedMessage
          messageId={message.id}
          writer={writer}
          at={message.createdAt}
          continues={continues}
          settled={chatLineSettled(answer)}
          edited={message.editedAt !== null}
          editing={actions.editor !== undefined}
          history={history}
          later={later}
          pinned={chatPinnedWords(message)}
          pinnedBy={chatPinnedBy(message)}
          actions={actions}
          under={under}
        >
          <ChatRowAnswered line={{ ...answer, message }} body={body} editor={actions.editor} />
        </FeedMessage>
      )}
    </ChatMessageBody>
  );
}

const SENT_NO_WORDS = "Sent with no text";

function useSentPictureDoor(sent: SentRow): AgentPictureDoor {
  const agentDoor = useAgentPictureDoor(sent.agentId);
  const itemId = sent.place === SENT_PLACE.ITEM ? sent.itemId : null;

  const readInbox = useCallback(
    (owner: string, attachmentId: string) =>
      askAct(ACT_KIND.AGENTS_INBOX_ATTACHMENT, { itemId: owner, attachmentId }),
    [],
  );

  return useMemo(
    () => (itemId === null ? agentDoor : { owner: itemId, read: readInbox, shownBy: sent.agentId }),
    [agentDoor, itemId, readInbox, sent.agentId],
  );
}

export function sentCopiedWords(sent: SentRow): string {
  const { answers } = sent;

  return answers === null || answers === undefined
    ? sent.text
    : answerCopyWords(answeredAsk(undefined, answers), sent.text);
}

export function SentFeedMessage({
  sent,
  writer,
  actions,
}: {
  sent: SentRow;
  writer: FeedWriter;
  actions: ChatMessageActions;
}): React.JSX.Element {
  const pictureDoor = useSentPictureDoor(sent);
  const answers = sent.answers ?? undefined;

  const files = useMemo<readonly MessageFileChip[]>(
    () =>
      (sent.files ?? []).map(({ name, mediaType, pictureId }) => ({
        name,
        mediaType,
        url: "",
        ...(pictureId === undefined ? undefined : { pictureId }),
      })),
    [sent.files],
  );

  const hasContent = sent.text.trim() !== "" || files.length > 0;

  const hasAnswer =
    answers !== undefined &&
    (answers.reply !== INBOX_REPLY.ANSWERED || (answers.steps?.length ?? 0) > 0);

  return (
    <QuoteHolder value={{ agentId: sent.agentId, messageId: sent.chatId ?? sent.id }}>
      <AgentPicturesProvider value={pictureDoor}>
        <SentMessage files={files} words={sent.text}>
          {(body) => (
            <FeedMessage messageId={sent.id} writer={writer} at={sent.sentAt} actions={actions}>
              <ThreadAnswer thread={[]} answers={answers} />
              {hasContent ? (
                <>
                  {body.files}
                  {body.words}
                </>
              ) : hasAnswer ? null : (
                <MetaReasonWords reason={{ words: SENT_NO_WORDS, tone: STATUS_TONE.NEUTRAL }} />
              )}
            </FeedMessage>
          )}
        </SentMessage>
      </AgentPicturesProvider>
    </QuoteHolder>
  );
}
