/**
 * feed-message.tsx -- one message of a thread in an Inbox feed card, whatever the thread: its writer's face and name, naming them as the Inbox's own thread does, when it was sent, its words, what stands under them, and the actions it offers.
 *
 * A task agent's Inbox thread and a Manager's chat thread stand side by side
 * in the feed (`inbox-feed.tsx`), so each of their messages is drawn here,
 * the two differing in what they hand it alone. The writer is named as the
 * Inbox's thread names them (`inbox-pane.tsx`): the agent by its name, which
 * hangs its card, a Manager's its Manager's card, and opens it; a member by
 * their name, which hangs their card and opens their page (`ActorRef`). The
 * agent's face is its Manager's where it is one, else its glyph; a member's,
 * their picture. Its actions are a chat message's bar and menu
 * (`useMessageActions`), each where the message takes it. The message the
 * reader's reminder on its thread stands on, come due, wears the reminder's
 * mark (`ChannelMessage`'s `reminded`).
 */

import { knownAsk } from "@repo/features/inbox-list-model";
import { INBOX_MESSAGE_AUTHOR, type InboxItem, type InboxMessage } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { CHAT_ASK_RESOLVED_WORDS, type ChatAskResolve } from "@repo/features/manager-chat-ask";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { CatalogModel } from "@repo/features/models-wire";
import { ChannelMessage, TIME_LOOK, Time } from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { namedCloser, useMemberDirectory, usePerson } from "../member-directory.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import { type ChatMessageActions, useMessageActions } from "./chat-message-actions.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { filesByName } from "./file-chips.js";
import { AnsweredCard, ResolvedCard } from "./inbox-ask-controls.js";
import { MessageWords, useMessageFiles } from "./inbox-message.js";
import { InboxPictures } from "./inbox-pictures.js";
import type { MessageRemind } from "./inbox-remind.js";
import { REPLY_SCOPE } from "./reply-to-selection.js";
import type { InboxImageReads } from "./use-task-inbox.js";

/** Who wrote a feed card's message. */
export const FEED_WRITER = {
  AGENT: "agent",
  PERSON: "person",
} as const;

/** A feed card's message's writer: the thread's agent, or a member. */
export type FeedWriter =
  | {
      readonly kind: typeof FEED_WRITER.AGENT;
      /** The agent as the task list carries it, whose name hangs its card; none before it is listed, its name standing alone. */
      readonly subject: AgentSubject | undefined;
      /** What it is called while it is not listed. */
      readonly name: string;
      /** Its Manager's face, where it is one, which stands in its glyph's place. */
      readonly face: ManagerFaceValue | undefined;
      readonly models: readonly CatalogModel[] | undefined;
      /** Opens its page. */
      readonly onOpen: () => void;
    }
  | {
      readonly kind: typeof FEED_WRITER.PERSON;
      /** The member as the wire names them; none where it names nobody. */
      readonly who: { readonly userId: string; readonly name: string } | undefined;
    };

/** A writer's face and name, each as its row draws it. */
interface WriterParts {
  readonly avatar: ReactNode;
  readonly name: ReactNode;
}

/**
 * The agent's face on its message, as every place naming an agent draws it
 * (`ActorMark`): its Manager's face where it is one, else its harness's mark
 * on its square, the worker's hard hat until the harness is known.
 */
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

/** A member's face and name, read against the workspace's members, each hanging their card and opening their page. */
function usePersonParts(
  who: { readonly userId: string; readonly name: string } | undefined,
): WriterParts {
  const person = usePerson(who);

  return {
    avatar: <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />,
    name: <ActorRef actor={person} nameOnly byName />,
  };
}

/** A writer's face and name, as the Inbox's thread draws them. */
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

/**
 * One message of a feed card's thread: `writer` named over its words
 * (`children`) with `at` beside, `under` under them, and its `actions`'
 * bar over its corner and menu beside it.
 */
export function FeedMessage({
  messageId,
  writer,
  at,
  edited = false,
  reminded = false,
  remindedAt,
  onRemoveReminder,
  actions,
  under,
  children,
}: {
  messageId: string;
  writer: FeedWriter;
  /** When it was sent. */
  at: number;
  /** Whether its words were edited since it was sent. */
  edited?: boolean | undefined;
  /** Whether the reader's reminder on its thread stands on it and came due. */
  reminded?: boolean | undefined;
  /** When that reminder was for, where known. */
  remindedAt?: number | undefined;
  /** Removes that reminder, which its mark's × presses; none draws no ×. */
  onRemoveReminder?: (() => void) | undefined;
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
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
        under={under}
        edited={edited}
        reminded={reminded}
        remindedAt={remindedAt}
        onRemoveReminder={onRemoveReminder}
      >
        {children}
      </ChannelMessage>
      {actions.menu}
    </>
  );
}

/**
 * The card at the head of the reply that answered an ask, as the Inbox's
 * thread draws it (`inbox-pane.tsx`): the ask it answered, found on the
 * item's thread, its picks checked; none for a reply that answers nothing,
 * or answers an ask the read no longer carries or this build does not know.
 */
function AnswerHead({
  item,
  message,
}: {
  item: InboxItem;
  message: InboxMessage;
}): React.JSX.Element | null {
  const { answers } = message;

  if (answers === undefined) return null;
  const asked = item.thread?.find((each) => each.id === answers.ask)?.ask;

  if (asked === undefined || !knownAsk(asked)) return null;

  return <AnsweredCard ask={asked} title={item.title} answers={answers} />;
}

/**
 * A member's answer on the Inbox thread of an ask a Manager's thread
 * carries, as a thread laying it among its messages where it was written
 * (`chatThreadLines`) draws it, a feed card's and a thread's tab alike: the
 * member's own message under their face and name, the ask's controls as
 * the answer left them at its head (`AnswerHead`) and its note and files
 * after, as the Inbox's own thread draws the reply that answered. Its
 * actions are its item's message's, copying the item's link.
 */
export function AskAnswerMessage({
  item,
  message,
  images,
  onView,
  onRemoveDue,
}: {
  item: InboxItem;
  message: InboxMessage;
  images: InboxImageReads;
  /** Removes the reminders of the card it stands in that came due, which its right-click's Remove reminder presses; none where none came due. */
  onRemoveDue?: (() => void) | undefined;
  /** Opens the thread it stands in, which Reply in thread presses; none where it stands in that thread already. */
  onView: (() => void) | undefined;
}): React.JSX.Element {
  // Note that the bar stands outside the words' files (`MessageWords`), so Copy is handed them, carrying a picture the note names.
  const { chips } = useMessageFiles(item.id, message, images);

  const actions = useMessageActions({
    words: message.text,
    files: filesByName(chips),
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
        actions={actions}
      >
        <AnswerHead item={item} message={message} />
        {words}
      </FeedMessage>
    </InboxPictures>
  );
}

/**
 * A member's resolve without an answer of an ask a Manager's thread
 * carries, laid where it was resolved (`chatThreadLines`), as an answer is
 * (`AskAnswerMessage`), a feed card's and a thread's tab alike: the
 * resolver's own message under their face and name, at when they resolved
 * it, the ask's controls stepped back with nothing picked at its head and
 * the words saying it was resolved without an answer (`ResolvedCard`), then
 * the note the close carried, where it carried one. Its actions are its
 * item's message's, copying the item's link.
 */
export function AskResolvedMessage({
  item,
  resolve,
  images,
  onView,
  onRemoveDue,
}: {
  item: InboxItem;
  resolve: ChatAskResolve;
  images: InboxImageReads;
  /** Removes the reminders of the card it stands in that came due, which its right-click's Remove reminder presses; none where none came due. */
  onRemoveDue?: (() => void) | undefined;
  /** Opens the thread it stands in, which Reply in thread presses; none where it stands in that thread already. */
  onView: (() => void) | undefined;
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const { at } = resolve;

  // Note that a resolve with no note stands as an empty message of its resolver's, so it carries no words and no files.
  const note: InboxMessage = resolve.note ?? {
    id: resolve.key,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    text: "",
    createdAt: at,
  };

  const { chips } = useMessageFiles(item.id, note, images);

  const actions = useMessageActions({
    words: resolve.note?.text ?? CHAT_ASK_RESOLVED_WORDS,
    files: filesByName(chips),
    onThread: onView,
    link: { kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id },
    removeDue: onRemoveDue,
  });

  const asked = item.thread?.find((each) => each.id === resolve.key)?.ask;

  return (
    <InboxPictures itemId={item.id} control={images}>
      <FeedMessage
        messageId={note.id}
        writer={{ kind: FEED_WRITER.PERSON, who: namedCloser(resolve.closer, directory) }}
        at={at}
        actions={actions}
      >
        <ResolvedCard ask={asked} title={item.title} />
        {resolve.note === undefined ? null : (
          <MessageWords itemId={item.id} message={resolve.note} images={images} />
        )}
      </FeedMessage>
    </InboxPictures>
  );
}

/** The item's agent as its messages name it: listed, its card hung from its name, which opens it; else by the holder's name alone. */
export interface ItemWriter {
  readonly subject: AgentSubject | undefined;
  readonly name: string;
  /** A Manager's face, for a Manager's own item on no task. */
  readonly face: ManagerFaceValue | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly onOpen: () => void;
}

/** One message an item's thread holds, in its card (`FeedMessage`), offering what a chat message offers that acts on an item: Reply in thread, its item's link, Mark as unread, which marks the whole item, and the item's reminder set on it (`remind`), where given. */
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
}: {
  item: InboxItem;
  message: InboxMessage;
  agent: ItemWriter;
  images: InboxImageReads;
  under?: ReactNode;
  onView: (() => void) | undefined;
  onMarkUnread: () => void;
  remind?: MessageRemind | undefined;
  /** Whether the item's reminder stands on this message and came due. */
  reminded?: boolean | undefined;
  /** When that reminder was for, where known. */
  remindedAt?: number | undefined;
  /** Removes that reminder, which its mark's × presses; none draws no ×. */
  onRemoveReminder?: (() => void) | undefined;
}): React.JSX.Element {
  const byAgent = message.author === INBOX_MESSAGE_AUTHOR.AGENT;

  // Note that the bar stands outside the words' files (`MessageWords`), so Copy is handed them, carrying a picture the words name.
  const { chips } = useMessageFiles(item.id, message, images);

  // Note that an item keeps one mark and one link, so each of its messages copies the item's link and marks the whole item unread.
  const actions = useMessageActions({
    words: message.text,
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
      reminded={reminded}
      remindedAt={remindedAt}
      onRemoveReminder={onRemoveReminder}
      actions={actions}
      under={under}
    >
      <AnswerHead item={item} message={message} />
      <MessageWords itemId={item.id} message={message} images={images} />
    </FeedMessage>
  );
}

/**
 * One message of a Manager's chat thread in a feed card: its writer, and
 * its files and words as the chat draws them (`ChatMessageBody`), so a
 * picture a member's words name stands where its marker does; its words
 * whole, and quoted into the card's box by Reply over them, as the
 * thread's tab offers.
 */
export function ChatThreadMessage({
  message,
  writer,
  reminded = false,
  remindedAt,
  onRemoveReminder,
  actions,
  under,
}: {
  message: ManagerChatLiveMessage;
  writer: FeedWriter;
  /** Whether the reader's reminder on the thread stands on this message and came due. */
  reminded?: boolean | undefined;
  /** When that reminder was for, where known. */
  remindedAt?: number | undefined;
  /** Removes that reminder, which its mark's × presses; none draws no ×. */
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
          edited={message.editedAt !== null}
          reminded={reminded}
          remindedAt={remindedAt}
          onRemoveReminder={onRemoveReminder}
          actions={actions}
          under={under}
        >
          {body.files}
          {body.words === null ? null : (
            <div className="contents" {...{ [REPLY_SCOPE]: "" }}>
              {body.words}
            </div>
          )}
        </FeedMessage>
      )}
    </ChatMessageBody>
  );
}
