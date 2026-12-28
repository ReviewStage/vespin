import type { InboxRow } from "@repo/features/inbox-digest";
import type { SettledSaid } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { ChatThreadAsk } from "@repo/features/manager-chat-ask";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { EDIT_HISTORY_READ, type EditHistoryRead } from "@repo/features/manager-chat-view";
import {
  itemAsk,
  RAW_TEXT_WORDS,
  type RawSource,
  rawTextBlocks,
  rawVersionBlocks,
} from "@repo/features/raw-text";
import type { ChatInboxReply, RawTextLook } from "@repo/ui-native";
import type { VersionedMessage } from "./use-chat-edit-history.js";

export interface RawMessage extends RawSource {
  readonly versioned: VersionedMessage | undefined;
}

export interface RawAsked {
  readonly messageId: string;
  readonly inbox: ChatInboxReply | undefined;
}

export function offersRawText(
  item: {
    readonly inbox?: ChatInboxReply | undefined;
    readonly settled?: SettledSaid | undefined;
    readonly words: string;
  },
  kept: boolean,
): boolean {
  const eventOnly = item.settled !== undefined && item.words === "";

  return kept || (item.inbox !== undefined && !eventOnly);
}

export function inboxRawMessage(
  thread: readonly NonNullable<InboxItem["thread"]>[number][],
  messageId: string,
): RawMessage | undefined {
  const message = thread.find((each) => each.id === messageId);

  return message === undefined
    ? undefined
    : { text: message.text, ask: message, versioned: { messageId, editedAt: null } };
}

export function chatRawMessage(
  { messageId, inbox }: RawAsked,
  messages: readonly ManagerChatLiveMessage[],
  asks: readonly ChatThreadAsk<InboxRow>[],
): RawMessage | undefined {
  if (inbox !== undefined) {
    const asked = asks.find(({ item }) => item.id === inbox.itemId);

    return asked === undefined ? undefined : inboxRawMessage(asked.thread, inbox.messageId);
  }

  const message = messages.find((each) => each.id === messageId);

  if (message === undefined) return undefined;
  const asked = asks.find(({ item }) => item.key === messageId);

  return {
    text: message.text,
    pictures: message.attachments,
    ask: asked === undefined ? undefined : itemAsk({ ...asked.item, thread: asked.thread }),
    versioned: message.editedAt === null ? undefined : { messageId, editedAt: message.editedAt },
  };
}

export function rawTextLook(message: RawMessage, read: EditHistoryRead): RawTextLook {
  const blocks = rawTextBlocks(message);

  if (message.versioned === undefined || read.state === EDIT_HISTORY_READ.READING)
    return { blocks, problem: undefined };

  return read.state === EDIT_HISTORY_READ.FAILED
    ? { blocks, problem: RAW_TEXT_WORDS.VERSIONS_UNREAD }
    : { blocks: [...blocks, ...rawVersionBlocks(read.versions)], problem: undefined };
}
