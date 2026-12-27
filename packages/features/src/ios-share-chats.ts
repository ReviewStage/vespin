import { Schema as EffectSchema, Option } from "effect";
import { type AgentTranscriptMessage, agentTranscriptMessageSchema } from "./agent-wire.js";
import type { InboxItem } from "./inbox-wire.js";
import {
  type ManagerChatLiveMessage,
  type ManagerChatThreadView,
  managerChatLiveMessageSchema,
} from "./manager-chat-live.js";
import { threadMessagesOf, withThreadReplies } from "./manager-chat-thread-read.js";
import { CHAT_THREAD_WORDS } from "./manager-chat-view.js";

export const SHARE_CHAT_KIND = {
  MANAGER: "manager",
  AGENT: "agent",
} as const;

export const SHARE_CHAT_BOUNDS = {
  CHATS: 13,
  MESSAGES: 30,
} as const;

const shareChatSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: EffectSchema.Literal(SHARE_CHAT_KIND.MANAGER),
    messages: EffectSchema.Array(managerChatLiveMessageSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(SHARE_CHAT_KIND.AGENT),
    messages: EffectSchema.Array(agentTranscriptMessageSchema),
  }),
]);

export type ShareChat =
  | {
      readonly kind: typeof SHARE_CHAT_KIND.MANAGER;
      readonly messages: readonly ManagerChatLiveMessage[];
      readonly asks?: readonly InboxItem[] | undefined;
    }
  | {
      readonly kind: typeof SHARE_CHAT_KIND.AGENT;
      readonly messages: readonly AgentTranscriptMessage[];
    };

export type KeptShareChats = Readonly<Record<string, typeof shareChatSchema.Encoded>>;

const encodeChat = EffectSchema.encodeUnknownOption(shareChatSchema);
const decodeChat = EffectSchema.decodeUnknownOption(shareChatSchema);

export function shareChatOf(chat: ShareChat): ShareChat {
  return chat.kind === SHARE_CHAT_KIND.MANAGER
    ? { ...chat, messages: chat.messages.slice(0, SHARE_CHAT_BOUNDS.MESSAGES) }
    : {
        kind: chat.kind,
        messages: chat.messages
          .slice(-SHARE_CHAT_BOUNDS.MESSAGES)
          .map(({ activity: _live, ...message }) => message),
      };
}

export interface ShareThread {
  readonly read: ManagerChatThreadView | undefined;
  readonly failed: boolean;
}

export function shareThreadMessages(
  chat: ShareChat | undefined,
  thread: ManagerChatThreadView,
): readonly ManagerChatLiveMessage[] {
  if (thread.root === undefined && thread.messages.length === 0) return [];

  return withThreadReplies(
    chat?.kind === SHARE_CHAT_KIND.MANAGER ? chat.messages : undefined,
    threadMessagesOf(thread),
  );
}

export function shareThreadTitle(
  chat: ShareChat | undefined,
  root: string,
  thread: ShareThread | undefined,
): string {
  const held =
    chat?.kind === SHARE_CHAT_KIND.MANAGER
      ? chat.messages.find(({ id }) => id === root)
      : undefined;

  return (thread?.read?.root ?? held)?.slackMirrored === true
    ? CHAT_THREAD_WORDS.SLACK_TITLE
    : CHAT_THREAD_WORDS.TITLE;
}

export type ShareThreads = ReadonlyMap<string, ReadonlyMap<string, ShareThread>>;

export function withShareThread(
  threads: ShareThreads,
  { to, root }: { readonly to: string; readonly root: string },
  change: (held: ShareThread) => ShareThread,
): ShareThreads {
  const held = threads.get(to);
  const thread = change(held?.get(root) ?? { read: undefined, failed: false });

  return new Map(threads).set(to, new Map(held).set(root, thread));
}

export function keptShareChats(
  placeIds: readonly string[],
  held: ReadonlyMap<string, ShareChat>,
  before: ReadonlyMap<string, ShareChat>,
): KeptShareChats {
  const chatsIn = (from: ReadonlyMap<string, ShareChat>) =>
    placeIds.flatMap((id) => {
      const chat = from.get(id);

      return chat === undefined ? [] : [[id, chat] as const];
    });

  const chats = new Map([...chatsIn(held), ...chatsIn(before).filter(([id]) => !held.has(id))]);

  return Object.fromEntries(
    [...chats].slice(0, SHARE_CHAT_BOUNDS.CHATS).flatMap(([id, chat]) =>
      Option.match(encodeChat(shareChatOf(chat)), {
        onNone: () => [],
        onSome: (encoded) => [[id, encoded] as const],
      }),
    ),
  );
}

const decodeHeld = EffectSchema.decodeUnknownOption(
  EffectSchema.fromJsonString(
    EffectSchema.Struct({
      chats: EffectSchema.optionalKey(
        EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
      ),
    }),
  ),
);

export function shareChatsRead(json: string): ReadonlyMap<string, ShareChat> {
  const held = Option.getOrUndefined(decodeHeld(json))?.chats ?? {};

  return new Map(
    Object.entries(held).flatMap(([id, chat]) =>
      Option.match(decodeChat(chat), {
        onNone: () => [],
        onSome: (decoded): [[string, ShareChat]] => [[id, decoded]],
      }),
    ),
  );
}

const decodeAccount = EffectSchema.decodeUnknownOption(
  EffectSchema.fromJsonString(EffectSchema.Struct({ accountId: EffectSchema.String })),
);

export function snapshotChatsOf(json: string, accountId: string): ReadonlyMap<string, ShareChat> {
  return Option.getOrUndefined(decodeAccount(json))?.accountId === accountId
    ? shareChatsRead(json)
    : new Map();
}
