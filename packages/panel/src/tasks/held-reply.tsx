import {
  filesLost,
  UNDELIVERED_FILES_LOST,
  UNDELIVERED_WORDS,
  type UndeliveredReply,
  undeliveredCause,
} from "@repo/features/inbox-undelivered";
import type { InboxItem } from "@repo/features/inbox-wire";
import { setupItemAsked } from "@repo/features/setup-card-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { VERB } from "@repo/features/words";
import {
  ChannelMessage,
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
import { ThreadAnswer } from "./inbox-ask-controls.js";
import { SendingReplyWords, useReader } from "./inbox-message.js";
import { useMessagesFromDevice } from "./thread-rows.js";
import {
  type PendingInboxReply,
  pendingRepliesOn,
  type TaskInboxControl,
  undeliveredRepliesOn,
} from "./use-task-inbox.js";

const SENDING = "Sending";

export interface MessageAuthor {
  readonly userId: string;
  readonly name: string;
}

function PersonAvatar({ who }: { who: MessageAuthor | undefined }): React.JSX.Element {
  const person = usePerson(who);

  return <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />;
}

export function useReaderAuthor(readerId: string | undefined): MessageAuthor | undefined {
  const reader = useReader(readerId);

  return readerId === undefined || reader.kind !== ACTOR_KIND.PERSON
    ? undefined
    : { userId: readerId, name: reader.name };
}

function UndeliveredMark({
  inbox,
  item,
  reply,
}: {
  inbox: TaskInboxControl;
  item: InboxItem;
  reply: UndeliveredReply;
}): React.JSX.Element {
  const fromDevice = useMessagesFromDevice();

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
            ...(filesLost(reply) || (fromDevice && reply.startsThread === true)
              ? []
              : [
                  {
                    label: VERB.TRY_AGAIN,
                    icon: <GLYPH.RETRY />,
                    onSelect: () => inbox.onRetryUndelivered(item, reply),
                  },
                ]),
            {
              label: UNDELIVERED_WORDS.EDIT,
              icon: <GLYPH.RENAME />,
              onSelect: () => inbox.onEditUndelivered(item, reply),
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
          cause: undeliveredCause(reply),
          about: { inboxItemId: item.id },
        })}
      />
    </>
  );
}

export type HeldReply =
  | { readonly sending: true; readonly reply: PendingInboxReply }
  | { readonly sending: false; readonly reply: UndeliveredReply };

export function heldRepliesOn(
  inbox: Pick<TaskInboxControl, "pendingReplies" | "undelivered">,
  item: InboxItem,
): readonly HeldReply[] {
  if (setupItemAsked(item) !== undefined) return [];

  return [
    ...undeliveredRepliesOn(inbox, item).map((reply) => ({ sending: false, reply }) as const),
    ...pendingRepliesOn(inbox.pendingReplies, item).map(
      (reply) => ({ sending: true, reply }) as const,
    ),
  ];
}

export function HeldReplyMessage({
  held,
  item,
  inbox,
  author,
  continues = false,
}: {
  held: HeldReply;
  item: InboxItem;
  inbox: TaskInboxControl;
  author: MessageAuthor | undefined;
  continues?: boolean | undefined;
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
      continues={continues}
      faded={!sending}
    >
      <ThreadAnswer thread={item.thread ?? []} answers={reply.answers} title={item.title}>
        {words}
      </ThreadAnswer>
    </ChannelMessage>
  );
}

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
  const replies = heldRepliesOn(inbox, item);

  if (replies.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-col">
      {replies.map((held) => (
        <HeldReplyMessage
          key={held.reply.key}
          held={held}
          item={item}
          inbox={inbox}
          author={author}
        />
      ))}
    </div>
  );
}
