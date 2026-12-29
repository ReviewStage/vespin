import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type ManagerChatMessage,
  readManagerChatMessage,
  readManagerChatMessageByKey,
} from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  type SlackThread,
} from "@repo/database/models/slack-installation-store";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  type AnsweredAsk,
  answerCopyWords,
  answeredAsk,
  type InboxAnswers,
  type InboxAsk,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { isPersonChatMetadata } from "@repo/features/transcript-lines";
import { type AwaitingLineMetadata, MESSAGE_CHANNEL } from "@repo/wire";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { logStoreFailure } from "../../http/store-failure.js";
import type { ChatAnswer, WithdrawChat } from "../../inbox/inbox-store.js";
import { FORK_KEY } from "./fork-key.js";
import type { SteerChat, SteerLine, Wake } from "./steer.js";

const TYPED: AwaitingLineMetadata = { channel: MESSAGE_CHANNEL.TYPED };

const CHAT_ID_BYTES = 4;

const KEYED_CHAT_ID_CHARS = 12;

function mintedChatId(): string {
  return randomBytes(CHAT_ID_BYTES).toString("hex");
}

function keyedChatId(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, KEYED_CHAT_ID_CHARS);
}

const threadRootOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  named: string | undefined,
) {
  if (named === undefined) return null;

  const parent = yield* hostedStoreOrUnavailable(
    readManagerChatMessage(yield* memberDb(userId), agentId, named),
  );

  if (Option.isNone(parent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return parent.value.threadRoot ?? parent.value.id;
});

function chatEditWords(message: ManagerChatMessage, after: string): string {
  const thread = message.threadRoot === null ? "" : ` in thread ${message.threadRoot}`;

  return `${message.authorName} edited message ${message.id}${thread}.\n\nBefore:\n${message.text}\n\nAfter:\n${after}`;
}

interface MessageSnapshot {
  readonly text: string;
  readonly answers: InboxAnswers | null;
}

interface InboxMessageEditShown {
  readonly itemId: string;
  readonly name: string;
  readonly title: string;
  readonly key: string;
  readonly chatId: string | null;
  readonly threadRoot: string | null;
  readonly ask: InboxAsk | undefined;
  readonly before: MessageSnapshot;
  readonly after: MessageSnapshot;
}

function stepLines(answered: AnsweredAsk): string {
  return answered.steps.map((step) => `- [${step.ticked ? "x" : " "}] ${step.words}`).join("\n");
}

function answerSnapshotWords(ask: InboxAsk | undefined, answers: InboxAnswers, text: string) {
  const answered = answeredAsk(ask, answers);

  return [answerCopyWords(answered, text), stepLines(answered)]
    .filter((part) => part !== "")
    .join("\n\n");
}

export function chatAnswerWords(ask: InboxAsk | undefined, answers: InboxAnswers): string {
  return answerSnapshotWords(ask, answers, "");
}

export function chatAnswerOf(
  message: ManagerChatMessage,
  answers: ReadonlyMap<string, ChatAnswer>,
): string | undefined {
  const answer = message.inboxMessageId === null ? undefined : answers.get(message.inboxMessageId);

  return answer === undefined ? undefined : chatAnswerWords(answer.ask, answer.answers);
}

function snapshotWords(ask: InboxAsk | undefined, snapshot: MessageSnapshot): string {
  return snapshot.answers === null
    ? snapshot.text
    : answerSnapshotWords(ask, snapshot.answers, snapshot.text);
}

function editPlace(edit: InboxMessageEditShown): string {
  if (edit.chatId === null) return `Inbox item ${edit.key}`;
  const thread = edit.threadRoot === null ? "" : ` in thread ${edit.threadRoot}`;

  return `message ${edit.chatId}${thread}`;
}

function inboxEditWords(edit: InboxMessageEditShown): string {
  const answersResolve = edit.before.answers === null && edit.after.answers !== null;
  const what = edit.after.answers === null ? "reply on" : "answer to";
  const said = snapshotWords(edit.ask, edit.before);

  const was = answersResolve
    ? ["Resolved without an answer.", said].filter((part) => part !== "").join("\n\n")
    : said;

  const now = snapshotWords(edit.ask, edit.after);

  return `${edit.name} edited their ${what} "${edit.title}" (${editPlace(edit)}).\n\nBefore:\n${was}\n\nAfter:\n${now}`;
}

export function inboxEditLine(
  edit: InboxMessageEditShown,
  clientKey: string,
): Omit<Wake, "sender"> {
  return {
    text: inboxEditWords(edit),
    clientKey,
    forkKey:
      edit.chatId === null
        ? FORK_KEY.inboxItem(edit.itemId)
        : FORK_KEY.thread({ id: edit.chatId, threadRoot: edit.threadRoot }),
    metadata: { channel: MESSAGE_CHANNEL.TYPED, app_words: true },
  };
}

export function chatEditLine(
  message: ManagerChatMessage,
  after: string,
  clientKey: string,
): Omit<Wake, "sender"> {
  return {
    text: chatEditWords(message, after),
    clientKey,
    forkKey: FORK_KEY.thread(message),
    metadata: { channel: MESSAGE_CHANNEL.TYPED, app_words: true },
  };
}

const THREAD_PREVIEW_CHARS = 80;

function threadPreview(text: string): string {
  const [first = ""] = text.trim().split("\n");

  return first.length > THREAD_PREVIEW_CHARS
    ? `${first.slice(0, THREAD_PREVIEW_CHARS).trimEnd()}…`
    : first;
}

function chatThreadDeleteWords(root: ManagerChatMessage): string {
  return `${root.authorName} deleted the thread "${threadPreview(root.text)}".`;
}

export function chatThreadDeleteLine(
  root: ManagerChatMessage,
  clientKey: string,
): Omit<Wake, "sender"> {
  return {
    text: chatThreadDeleteWords(root),
    clientKey,
    forkKey: FORK_KEY.thread(root),
    metadata: { channel: MESSAGE_CHANNEL.TYPED, app_words: true },
    serverWords: "",
    mentionWords: "",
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
  line: Pick<SteerLine, "clientKey" | "sender" | "metadata" | "adopts">,
  threadRoot?: string,
  id: string = keyedChatId(line.clientKey),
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

  return Effect.flatMap(memberDb(userId), (db) => readManagerChatMessage(db, agent.id, key)).pipe(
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

export function spokenLineChat(
  userId: string,
  agent: Agent,
  lineKey: string | undefined,
): Effect.Effect<SteerChat | undefined, never, DatabaseServices> {
  if (agent.kind !== AGENT_KIND.MANAGER || lineKey === undefined) return Effect.succeed(undefined);

  return Effect.flatMap(memberDb(userId), (db) =>
    readManagerChatMessageByKey(db, agent.id, lineKey),
  ).pipe(
    Effect.map(
      Option.match({
        onNone: () => undefined,
        onSome: (spoken): SteerChat => ({
          id: spoken.id,
          threadRoot: spoken.threadRoot ?? spoken.id,
        }),
      }),
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export function withdrawChatOf(
  agent: { readonly userId: string; readonly agentId: string },
  key: string,
): Effect.Effect<WithdrawChat | undefined, never, DatabaseServices> {
  return Effect.flatMap(memberDb(agent.userId), (db) =>
    readManagerChatMessage(db, agent.agentId, key),
  ).pipe(
    Effect.map((asked) =>
      Option.isSome(asked) && asked.value.authorKind === MANAGER_CHAT_AUTHOR.AGENT
        ? {
            askId: asked.value.id,
            chatId: mintedChatId(),
            clientKey: randomUUID(),
            authorName: asked.value.authorName,
          }
        : undefined,
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export const slackThreadChat = /* @__PURE__ */ Effect.fnUntraced(function* (
  thread: SlackThread & { readonly agentId: string },
  message: { readonly key: string; readonly words: string },
) {
  const id = keyedChatId(message.key);
  const root = yield* claimSlackThreadChatRoot({ ...thread, root: id });

  const chat: SteerChat = {
    id,
    threadRoot: Option.getOrNull(Option.filter(root, (standing) => standing !== id)),
    text: message.words,
  };

  return chat;
});
