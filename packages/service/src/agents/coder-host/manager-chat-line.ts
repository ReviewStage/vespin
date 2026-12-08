import { randomBytes } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  chatOfInboxReply,
  type ManagerChatMessage,
  readManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  type SlackThread,
} from "@repo/database/models/slack-installation-store";
import type { AwaitingLineMetadata } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { isPersonChatMetadata } from "@repo/features/transcript-lines";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { logStoreFailure } from "../../http/store-failure.js";
import type { SteerChat, SteerLine } from "./steer.js";

const TYPED: AwaitingLineMetadata = { channel: MESSAGE_CHANNEL.TYPED };

const CHAT_ID_BYTES = 4;

function mintedChatId(): string {
  return randomBytes(CHAT_ID_BYTES).toString("hex");
}

const threadRootOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  named: string | undefined,
) {
  if (named === undefined) return null;

  const parent = yield* hostedStoreOrUnavailable(readManagerChatMessage(userId, agentId, named));

  if (Option.isNone(parent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return parent.value.threadRoot ?? parent.value.id;
});

function chatEditWords(message: ManagerChatMessage, after: string): string {
  const thread = message.threadRoot === null ? "" : ` in thread ${message.threadRoot}`;

  return `${message.authorName} edited message ${message.id}${thread}.\n\nBefore:\n${message.text}\n\nAfter:\n${after}`;
}

export function chatEditLine(
  message: ManagerChatMessage,
  after: string,
  clientKey: string,
): Omit<SteerLine, "sender"> {
  return {
    text: chatEditWords(message, after),
    clientKey,
    metadata: { channel: MESSAGE_CHANNEL.TYPED, app_words: true },
  };
}

function isPersonsOwn(line: Pick<SteerLine, "sender" | "metadata" | "adopts">): boolean {
  return (
    line.sender.kind === MESSAGE_SENDER.MEMBER &&
    line.adopts === undefined &&
    isPersonChatMetadata(line.metadata ?? TYPED)
  );
}

function chatWordsOf(metadata: AwaitingLineMetadata | undefined): string | undefined {
  return metadata !== undefined &&
    "channel" in metadata &&
    metadata.channel === MESSAGE_CHANNEL.SLACK
    ? metadata.words
    : undefined;
}

export const chatOfLine = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  line: Pick<SteerLine, "sender" | "metadata" | "adopts">,
  threadRoot?: string,
  id: string = mintedChatId(),
) {
  if (agent.kind !== AGENT_KIND.MANAGER || !isPersonsOwn(line)) return undefined;
  const root = yield* threadRootOf(userId, agent.id, threadRoot);

  const words = chatWordsOf(line.metadata);

  const chat: SteerChat = {
    id,
    threadRoot: root,
    ...(words === undefined ? undefined : { text: words }),
  };

  return chat;
});

export function inboxReplyChat(
  userId: string,
  agent: Agent,
  key: string,
  reply: { readonly text: string; readonly inboxMessageId: string },
): Effect.Effect<SteerChat | undefined, never, DatabaseServices> {
  if (agent.kind !== AGENT_KIND.MANAGER) return Effect.succeed(undefined);

  return readManagerChatMessage(userId, agent.id, key).pipe(
    Effect.map(
      Option.match({
        onNone: () => undefined,
        onSome: (asked): SteerChat => ({
          id: mintedChatId(),
          threadRoot: asked.threadRoot ?? asked.id,
          text: reply.text,
          inboxMessageId: reply.inboxMessageId,
        }),
      }),
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export function chatIdOfReplyOrMessage(
  userId: string,
  agentId: string,
  messageId: string,
  now: Date,
) {
  return Effect.map(
    hostedStoreOrUnavailable(
      chatOfInboxReply(userId, { agentId, inboxMessageId: messageId, id: mintedChatId(), now }),
    ),
    (chat) => Option.getOrElse(chat, () => messageId),
  );
}

export const slackThreadChat = /* @__PURE__ */ Effect.fnUntraced(function* (
  thread: SlackThread & { readonly agentId: string },
  words: string,
) {
  const id = mintedChatId();
  const root = yield* claimSlackThreadChatRoot({ ...thread, root: id });

  const chat: SteerChat = {
    id,
    threadRoot: Option.getOrNull(Option.filter(root, (standing) => standing !== id)),
    text: words,
  };

  return chat;
});
