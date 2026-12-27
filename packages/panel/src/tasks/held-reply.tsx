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
import { TIME_LOOK } from "@repo/features/time-look";
import { VERB } from "@repo/features/words";
import { MessageNotSent } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode } from "react";
import { ACTOR_KIND } from "../actor-model.js";
import { ACTOR_SIZE, ActorRef } from "../actor-ref.js";
import { failureShown } from "../failure-report.js";
import { usePerson } from "../member-directory.js";
import { Time } from "../time.js";
import { attachmentChips } from "./attached-file-chips.js";
import { ChannelMessage } from "./channel-message.js";
import { type MessageOffers, useMessageActions } from "./chat-message-actions.js";
import { filesByName, markedPictureFiles } from "./file-chips.js";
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

function useReplyRemedies(
  held: HeldReply,
  item: InboxItem,
  inbox: TaskInboxControl,
): Pick<MessageOffers, "send" | "onEdit" | "discard"> {
  const fromDevice = useMessagesFromDevice();

  if (held.sending) return {};
  const { reply } = held;

  return {
    send:
      filesLost(reply) || (fromDevice && reply.startsThread === true)
        ? undefined
        : {
            label: VERB.TRY_AGAIN,
            icon: <GLYPH.RETRY aria-hidden="true" />,
            onSelect: () => inbox.onRetryUndelivered(item, reply),
          },
    onEdit: () => inbox.onEditUndelivered(item, reply),
    discard: {
      label: UNDELIVERED_WORDS.DELETE,
      icon: <GLYPH.DELETE aria-hidden="true" />,
      danger: true,
      onSelect: () => inbox.onDropUndelivered(reply.key),
    },
  };
}

function ReplyNotSent({
  item,
  reply,
  remedies,
}: {
  item: InboxItem;
  reply: UndeliveredReply;
  remedies: Pick<MessageOffers, "send" | "discard">;
}): React.JSX.Element {
  const why = filesLost(reply) ? UNDELIVERED_FILES_LOST : reply.why;

  return (
    <MessageNotSent
      label={UNDELIVERED_WORDS.NOT_SENT}
      reason={why === "" ? UNDELIVERED_WORDS.NOT_SENT : why}
      acts={[remedies.send, remedies.discard].flatMap((act) =>
        act === undefined ? [] : [{ label: act.label, onPress: act.onSelect }],
      )}
      failure={failureShown({
        surface: FAILURE_SURFACE.INBOX_ANSWER,
        cause: undeliveredCause(reply),
        about: { inboxItemId: item.id },
      })}
    />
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
  const remedies = useReplyRemedies(held, item, inbox);
  const marked = markedPictureFiles(reply.text, attachmentChips(reply.attachments));

  const actions = useMessageActions({
    words: marked.words,
    files: filesByName(marked.files),
    ...remedies,
  });

  const words = (
    <SendingReplyWords text={reply.text} attachments={reply.attachments} uploading={sending} />
  );

  return (
    <>
      <ChannelMessage
        avatar={<PersonAvatar who={author} />}
        name={author?.name ?? ""}
        at={sending ? SENDING : <Time at={reply.at} look={TIME_LOOK.DAY} />}
        continues={continues}
        faded={!sending}
        contextMenu={actions.contextMenu}
        held={actions.held}
        actions={actions.bar}
        under={
          held.sending ? undefined : (
            <ReplyNotSent item={item} reply={held.reply} remedies={remedies} />
          )
        }
      >
        <ThreadAnswer thread={item.thread ?? []} answers={reply.answers} title={item.title} />
        {words}
      </ChannelMessage>
      {actions.menu}
    </>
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
