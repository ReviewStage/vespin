import {
  answerCopyWords,
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  type ChatAskQuiet,
  type ChatAskResolve,
  type ChatLineAnswer,
  chatAskMessage,
  chatAskQuietShown,
  chatLineSettled,
  SETTLED_SAID,
  type SettledSaid,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatPinnedWords } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { CatalogModel } from "@repo/features/models-wire";
import { AskEventLines, ChannelMessage, TIME_LOOK, Time } from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { namedCloser, useMemberDirectory, usePerson } from "../member-directory.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import {
  type ChatMessageActions,
  useChatMessageActions,
  useMessageActions,
} from "./chat-message-actions.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { filesByName } from "./file-chips.js";
import { ThreadAnswer } from "./inbox-ask-controls.js";
import { MessageWords, useMessageFiles } from "./inbox-message.js";
import { InboxPictures } from "./inbox-pictures.js";
import type { MessageRemind } from "./inbox-remind.js";
import { useChatAsks } from "./manager-chat-ask.js";
import { type ChatPin, chatPinnedBy } from "./manager-chat-pins.js";
import type { ChatReact } from "./manager-chat-reactions.js";
import { REPLY_SCOPE } from "./reply-to-selection.js";
import type { SentMessageBody } from "./skill-chip.js";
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
    };

interface WriterParts {
  readonly avatar: ReactNode;
  readonly name: ReactNode;
}

function AgentFace({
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

function usePersonParts(
  who: { readonly userId: string; readonly name: string } | undefined,
): WriterParts {
  const person = usePerson(who);

  return {
    avatar: <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />,
    name: <ActorRef actor={person} nameOnly byName />,
  };
}

function useWriterParts(writer: FeedWriter): WriterParts {
  const person = usePersonParts(writer.kind === FEED_WRITER.PERSON ? writer.who : undefined);

  if (writer.kind === FEED_WRITER.PERSON) return person;
  const { subject, models, onOpen } = writer;

  return {
    avatar: <AgentFace face={writer.face} subject={subject} name={writer.name} />,
    name:
      subject === undefined ? (
        writer.name
      ) : (
        <AgentActorRef subject={subject} models={models} onOpen={onOpen} nameOnly />
      ),
  };
}

export function FeedMessage({
  messageId,
  writer,
  at,
  continues = false,
  edited = false,
  reminded = false,
  remindedAt,
  onRemoveReminder,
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
  reminded?: boolean | undefined;
  remindedAt?: number | undefined;
  onRemoveReminder?: (() => void) | undefined;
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
        at={<Time at={at} look={TIME_LOOK.DAY} />}
        sentAt={at}
        continues={continues}
        settled={settled}
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
        under={under}
        edited={edited}
        reminded={reminded}
        remindedAt={remindedAt}
        onRemoveReminder={onRemoveReminder}
        pinned={pinned}
        pinnedBy={pinnedBy}
      >
        {children}
      </ChannelMessage>
      {actions.menu}
    </>
  );
}

function copiedWords(item: InboxItem, message: InboxMessage): string {
  const { answers } = message;

  return answers === undefined
    ? message.text
    : answerCopyWords(threadAnswered(item.thread ?? [], answers), message.text);
}

function chatMessageOfReply(item: InboxItem, message: InboxMessage): ManagerChatLiveMessage {
  return {
    id: message.id,
    seq: 0,
    clientKey: message.clientKey ?? message.id,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: message.member?.userId ?? null,
    authorName: message.member?.name ?? "",
    text: message.text,
    attachments: [],
    threadRoot: chatAskMessage(item) ?? null,
    broadcast: false,
    turnId: null,
    lineId: null,
    inboxMessageId: message.id,
    createdAt: message.createdAt,
    editedAt: null,
  };
}

export function AskAnswerMessage({
  item,
  message,
  images,
  react,
  pin,
  onView,
  onRemoveDue,
  continues = false,
  settled,
}: {
  item: InboxItem;
  message: InboxMessage;
  images: InboxImageReads;
  react: ChatReact | undefined;
  pin: ChatPin | undefined;
  settled?: SettledSaid | undefined;
  onRemoveDue?: (() => void) | undefined;
  continues?: boolean | undefined;
  onView: (() => void) | undefined;
}): React.JSX.Element {
  const actions = useChatMessageActions({
    message: chatMessageOfReply(item, message),
    react,
    pin,
    onThread: onView,
    link: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id },
    removeDue: onRemoveDue,
  });

  const words = <MessageWords itemId={item.id} message={message} images={images} />;

  return (
    <InboxPictures itemId={item.id} control={images}>
      <FeedMessage
        messageId={message.id}
        writer={{ kind: FEED_WRITER.PERSON, who: message.member }}
        at={message.createdAt}
        continues={continues}
        settled={settled}
        actions={actions}
      >
        <ThreadAnswer thread={item.thread ?? []} answers={message.answers} title={item.title} />
        {words}
      </FeedMessage>
    </InboxPictures>
  );
}

export function AskResolvedMessage({
  item,
  resolve,
  images,
  react,
  pin,
}: {
  item: InboxItem;
  resolve: ChatAskResolve;
  images: InboxImageReads;
  react: ChatReact | undefined;
  pin: ChatPin | undefined;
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

  return (
    <AskAnswerMessage
      item={item}
      message={message}
      images={images}
      react={resolve.note === undefined ? undefined : react}
      pin={resolve.note === undefined ? undefined : pin}
      onView={undefined}
      settled={SETTLED_SAID.RESOLVED}
    />
  );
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
}: {
  line: ChatLineAnswer & { readonly message: ManagerChatLiveMessage };
  body: SentMessageBody;
}): React.JSX.Element {
  const asks = useChatAsks();
  const answers = line.message.answers ?? undefined;

  if (answers === undefined) {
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
        <ThreadAnswer thread={line.askThread ?? []} answers={answers} title={line.askItem?.title} />
      </AskedPictures>
      {body.words}
      {body.files}
    </>
  );
}

export function AskEvents({
  quiet,
  agentName,
}: {
  quiet: readonly ChatAskQuiet[];
  agentName: string;
}): React.JSX.Element {
  return <AskEventLines lines={quiet.map((each) => chatAskQuietShown(each, agentName))} />;
}

export interface ItemWriter {
  readonly subject: AgentSubject | undefined;
  readonly name: string;
  readonly face: ManagerFaceValue | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly onOpen: () => void;
}

export function HeldItemMessage({
  item,
  message,
  agent,
  images,
  under,
  onView,
  onMarkUnread,
  remind,
  reminded = false,
  remindedAt,
  onRemoveReminder,
  continues = false,
  settled,
}: {
  item: InboxItem;
  message: InboxMessage;
  agent: ItemWriter;
  images: InboxImageReads;
  under?: ReactNode;
  onView: (() => void) | undefined;
  onMarkUnread: () => void;
  remind?: MessageRemind | undefined;
  reminded?: boolean | undefined;
  remindedAt?: number | undefined;
  onRemoveReminder?: (() => void) | undefined;
  continues?: boolean | undefined;
  settled?: SettledSaid | undefined;
}): React.JSX.Element {
  const byAgent = message.author === INBOX_MESSAGE_AUTHOR.AGENT;

  const { chips } = useMessageFiles(item.id, message, images);

  const actions = useMessageActions({
    words: copiedWords(item, message),
    files: filesByName(chips),
    onThread: onView,
    link: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id },
    onMarkUnread,
    remind,
  });

  const writer: FeedWriter = byAgent
    ? { kind: FEED_WRITER.AGENT, ...agent }
    : { kind: FEED_WRITER.PERSON, who: message.member };

  return (
    <FeedMessage
      messageId={message.id}
      writer={writer}
      at={message.createdAt}
      continues={continues}
      settled={settled}
      reminded={reminded}
      remindedAt={remindedAt}
      onRemoveReminder={onRemoveReminder}
      actions={actions}
      under={under}
    >
      <ThreadAnswer thread={item.thread ?? []} answers={message.answers} title={item.title} />
      <MessageWords itemId={item.id} message={message} images={images} />
    </FeedMessage>
  );
}

export function ChatThreadMessage({
  message,
  answer = NO_ANSWER,
  writer,
  continues = false,
  reminded = false,
  remindedAt,
  onRemoveReminder,
  actions,
  under,
}: {
  message: ManagerChatLiveMessage;
  answer?: ChatLineAnswer | undefined;
  writer: FeedWriter;
  continues?: boolean | undefined;
  reminded?: boolean | undefined;
  remindedAt?: number | undefined;
  onRemoveReminder?: (() => void) | undefined;
  actions: ChatMessageActions;
  under: ReactNode;
}): React.JSX.Element {
  return (
    <ChatMessageBody message={message}>
      {(body) => (
        <FeedMessage
          messageId={message.id}
          writer={writer}
          at={message.createdAt}
          continues={continues}
          settled={chatLineSettled(answer)}
          edited={message.editedAt !== null}
          reminded={reminded}
          remindedAt={remindedAt}
          onRemoveReminder={onRemoveReminder}
          pinned={chatPinnedWords(message)}
          pinnedBy={chatPinnedBy(message)}
          actions={actions}
          under={under}
        >
          <ChatRowAnswered
            line={{ ...answer, message }}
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
        </FeedMessage>
      )}
    </ChatMessageBody>
  );
}
