/**
 * held-reply.tsx -- a reply of the reader's the window holds until its item does, on its way or not delivered, drawn as the message it becomes.
 *
 * Wherever a thread is drawn as a channel's messages (an Inbox feed card,
 * its thread tab, a Manager thread's ask box), the reader's reply on its way
 * stands in the row its landed message will: their face and name over its
 * words, at the same indent and width, "Sending" where its time will stand,
 * so nothing moves as it lands. One that did not go stands the same way, its
 * words faded and "Not delivered" with the mark whose menu says why and
 * offers Retry, Edit, and Delete in its time's place. There is no other way
 * to draw one.
 */

import {
  filesLost,
  UNDELIVERED_FILES_LOST,
  UNDELIVERED_WORDS,
  type UndeliveredReply,
} from "@repo/features/inbox-undelivered";
import type { InboxItem } from "@repo/features/inbox-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  ChannelMessage,
  LineClamp,
  MessageFailedMark,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { ACTOR_KIND } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorRef } from "../actor-ref.js";
import { failureShown } from "../failure-report.js";
import { usePerson } from "../member-directory.js";
import { SendingReplyWords, useReader } from "./inbox-message.js";
import {
  type PendingInboxReply,
  pendingRepliesOn,
  type TaskInboxControl,
  undeliveredRepliesOn,
} from "./use-task-inbox.js";

/** What a reply on its way says beside it. */
export const SENDING = "Sending";

/** A member as a message heads them: their account and the name it carries. */
export interface MessageAuthor {
  readonly userId: string;
  readonly name: string;
}

/** A person's picture on their message, read against the workspace's members. */
export function PersonAvatar({ who }: { who: MessageAuthor | undefined }): React.JSX.Element {
  const person = usePerson(who);

  return <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />;
}

/**
 * The reader as their own messages head them: by the name the workspace's
 * members, else their account, name them, never the You a sentence names
 * them by; none where nothing names them.
 */
export function useReaderAuthor(readerId: string | undefined): MessageAuthor | undefined {
  const reader = useReader(readerId);

  return readerId === undefined || reader.kind !== ACTOR_KIND.PERSON
    ? undefined
    : { userId: readerId, name: reader.name };
}

/**
 * What a reply of the reader's that did not go wears beside its words, as
 * the Inbox's thread keeps one: "Not delivered" and the mark whose menu
 * says why and offers Retry, Edit, and Delete, wherever the reply stands.
 */
export function UndeliveredMark({
  inbox,
  item,
  reply,
}: {
  inbox: TaskInboxControl;
  item: InboxItem;
  reply: UndeliveredReply;
}): React.JSX.Element {
  return (
    <>
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.DANGER}>
        {UNDELIVERED_WORDS.NOT_DELIVERED}
      </Text>
      <MessageFailedMark
        label={UNDELIVERED_WORDS.NOT_DELIVERED}
        reason={filesLost(reply) ? UNDELIVERED_FILES_LOST : reply.why}
        replayUnmasked
        groups={[
          [
            // Note that one a relaunch took the files from never goes without them; Edit attaches them again.
            ...(filesLost(reply)
              ? []
              : [
                  {
                    label: UNDELIVERED_WORDS.RETRY,
                    icon: <GLYPH.RETRY />,
                    onSelect: () => inbox.onRetryUndelivered(item, reply.key),
                  },
                ]),
            {
              label: UNDELIVERED_WORDS.EDIT,
              icon: <GLYPH.RENAME />,
              onSelect: () => inbox.onEditUndelivered(item, reply.key),
            },
          ],
          [
            {
              label: UNDELIVERED_WORDS.DELETE,
              icon: <GLYPH.DELETE />,
              danger: true,
              onSelect: () => inbox.onDropUndelivered(reply.key),
            },
          ],
        ]}
        failure={failureShown({
          surface: FAILURE_SURFACE.INBOX_ANSWER,
          cause: FAILURE_CONDITION.NOT_KEPT,
          about: { inboxItemId: item.id },
        })}
      />
    </>
  );
}

/** A reply the window holds: on its way, or one that did not go. */
export type HeldReply =
  | { readonly sending: true; readonly reply: PendingInboxReply }
  | { readonly sending: false; readonly reply: UndeliveredReply };

/**
 * One reply of the reader's the window holds, drawn as the message it
 * becomes (`ChannelMessage`): their face and name, its words, its files going
 * up while it goes, and "Sending" or "Not delivered" where its time will
 * stand; stopped at six lines with Show more where `clamp` asks, as a card's
 * messages are.
 */
export function HeldReplyMessage({
  held,
  item,
  inbox,
  author,
  clamp = false,
}: {
  held: HeldReply;
  item: InboxItem;
  /** The item's reply controller, which a reply not delivered is retried, edited, and deleted through. */
  inbox: TaskInboxControl;
  /** The reader as their own messages head them; none where nothing names them. */
  author: MessageAuthor | undefined;
  clamp?: boolean | undefined;
}): React.JSX.Element {
  const { reply, sending } = held;

  const words = (
    <SendingReplyWords text={reply.text} attachments={reply.attachments} uploading={sending} />
  );

  return (
    <ChannelMessage
      avatar={<PersonAvatar who={author} />}
      name={author?.name ?? ""}
      at={held.sending ? SENDING : <UndeliveredMark inbox={inbox} item={item} reply={held.reply} />}
      faded={!sending}
    >
      {clamp ? <LineClamp>{words}</LineClamp> : words}
    </ChannelMessage>
  );
}

/**
 * The reader's replies on `item` the window holds, in the order its thread
 * stands them, those that did not go first: each drawn as the message it
 * becomes (`HeldReplyMessage`); nothing where none is held.
 */
export function HeldReplies({
  inbox,
  item,
  readerId,
}: {
  inbox: TaskInboxControl;
  item: InboxItem;
  readerId: string | undefined;
}): ReactNode {
  const author = useReaderAuthor(readerId);
  const pending = pendingRepliesOn(inbox.pendingReplies, item);
  const undelivered = undeliveredRepliesOn(inbox, item);

  if (pending.length === 0 && undelivered.length === 0) return null;

  // Note that each reply stands under its own key, which no other reply shares.
  return (
    <div className="flex min-w-0 flex-col">
      {undelivered.map((reply) => (
        <HeldReplyMessage
          key={reply.key}
          held={{ sending: false, reply }}
          item={item}
          inbox={inbox}
          author={author}
        />
      ))}
      {pending.map((reply) => (
        <HeldReplyMessage
          key={reply.key}
          held={{ sending: true, reply }}
          item={item}
          inbox={inbox}
          author={author}
        />
      ))}
    </div>
  );
}
