import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { stampAgentSaid } from "@repo/database/models/agent-chat-reads";
import type { Agent } from "@repo/database/models/agent-store";
import { ATTACHMENT_BODY, type StoredAttachment } from "@repo/database/models/attachment-body";
import {
  type PictureToKeep,
  readConversationPicture,
} from "@repo/database/models/conversation-pictures";
import {
  readManagerChatMessage,
  readManagerChatMessageByKey,
} from "@repo/database/models/manager-chat-messages";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { MEDIA_EXTENSION } from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import {
  INBOX_PICTURE_IN_WORDS,
  inboxPictureDestination,
  inboxSandboxPicturePaths,
  type PicturesCut,
  trimmedWithoutPictures,
} from "@repo/features/inbox-attachment-link";
import { INBOX_BOUNDS, INBOX_TOOL, inboxThreadPostInputSchema } from "@repo/features/inbox-wire";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import { measuredMedia, sniffMediaType } from "@repo/features/media-signature";
import { insideCode } from "@repo/features/mention-link";
import { cutLine } from "@repo/features/plain-words";
import type { WireRecord } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Clock, Effect, Option, Predicate, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, EXCESS_KEYS, isRecord, type UnparsedWireValue } from "../../core.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { agentInboxItemOfKey, type InboxBodyPicture, sampleOf } from "../../inbox/inbox-store.js";
import type { SlackBot, SlackUpload } from "../../slack/slack-bot.js";
import { postChatReplyToSlack } from "../../slack/slack-chat-mirror.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import { keepStoredPictures, pictureToKeep } from "../../storage/attachment-keeps.js";
import {
  type AttachmentUploads,
  copyAttachment,
  withAttachmentUploads,
} from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { type AgentCall, agentToolRejected, callerAgent } from "../agent-tools.js";
import { experimentsOnIn } from "../workspace-experiment-on.js";
import { SANDBOX_DOOR_MAX_BYTES } from "../workspace-mcp/sandbox-door.js";
import {
  askWords,
  INBOX_REFUSAL,
  type InboxWriteResult,
  openAskStanding,
  pictureWords,
  postChatAsk,
  postToInbox,
  readableBodyFiles,
  readyChatAsk,
  type ThreadPoster,
} from "./inbox.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { keptAddressesIn } from "./inbox-kept-picture.js";
import { MANAGER_SAID, turnThreadOf, writeManagerSaid } from "./manager-chat-row.js";
import { TRANSCRIPT_FULL_WORDS } from "./show-media.js";
import { readNativeTurnHanded } from "./turn-message.js";

const SEND_TO_USER_CHARS = 8_000;

const SEND_TO_USER_ID_CHARS = 200;

const SEND_TO_USER_REFUSAL = {
  UNREADABLE: "Not sent: pass text, the message's words in Markdown; nothing else is read.",
  TOO_LONG: (length: number) =>
    `Not sent: text is ${length} characters, over the ${SEND_TO_USER_CHARS} one message may spell; say it shorter, or in two messages.`,
  NOT_MANAGER: "Not sent: only a Manager sends to its chat.",
  SPOKEN:
    "You're on a call: answer in plain text; the voice will say it. Send only a message with an ask for a person here.",
  UNKEPT: "Not sent: the message could not be kept just now. The call may be made again.",
  NO_THREAD: (id: string) =>
    `Not sent: No message in your chat has the id ${id}. Use chat_read_messages or chat_search to find message ids.`,
  UNASKED: "Not sent: to and title name an ask's; add the ask, or leave them out.",
  NO_INBOX:
    "Not sent: the member your asks would wait on keeps no Inbox, so a message takes no ask; ask in its words instead.",
  ASK_REFUSED: (reason: string) => `Not sent: its ask was refused. ${reason}`,
  FULL: `Not sent: ${TRANSCRIPT_FULL_WORDS}`,
} as const;

const SEND_TO_USER_INPUT = Schema.Struct({
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(SEND_TO_USER_CHARS)),
    "One message, in Markdown, as people will read it in your chat: a line or two making one point, with mention links for what they can open.",
  ),
  thread_ts: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(SEND_TO_USER_ID_CHARS)),
      "The parent message's id, to make this message a reply in its thread.",
    ),
  ),
  ask: inboxThreadPostInputSchema.fields.ask,
  to: inboxThreadPostInputSchema.fields.to,
  title: inboxThreadPostInputSchema.fields.title,
  replaces: inboxThreadPostInputSchema.fields.replaces,
});

const readInput = Schema.decodeUnknownResult(SEND_TO_USER_INPUT);

const readPost = readEither(inboxThreadPostInputSchema, { excess: EXCESS_KEYS.DROP });

const ASK_KEYS = ["ask", "to", "title", "replaces"] as const;

const CHAT_THREAD_WORDS =
  "Reply in threads. When you answer or follow up on a message, set thread_ts to its thread's " +
  "parent message id. Leave thread_ts out only to bring up something new.";

const SLACK_THREAD_WORDS =
  " A thread of your chat may mirror a Slack thread: its people's Slack messages land in it, and " +
  "your reply there with thread_ts is posted in that Slack thread too, under your name, so answer " +
  `a Slack thread's message this way rather than with ${AGENT_TOOL.SEND_SLACK_MESSAGE}.`;

const SLACK_MIRRORED = "Also posted in the Slack thread this thread mirrors.";

const SEND_TO_USER_WORDS =
  "Send a message to your chat, the only way your words reach people: your page shows people's " +
  `messages, these, and the files you show with ${AGENT_TOOL.SHOW_MEDIA} alone, never your other text or tool calls. ` +
  "Everyone who can open you sees " +
  "the same chat, so write to all of them, and each of them sees your row marked unread until they " +
  "open it. Call it to answer someone, to report what is done, or " +
  "to say what you are waiting on; a turn that sends nothing shows nothing. An acknowledgment " +
  `with nothing new to add is a 👍 reaction with ${AGENT_TOOL.REACT_CHAT}, never a message. ` +
  "Write as a coworker " +
  "would on Slack: several short messages rather than one long one, one point to each, concise " +
  "and straight to the point, with no greeting, filler, or recap, and no headers or long lists " +
  "unless what you say needs them. " +
  pictureWords({ pdf: false }) +
  "Draw the picture a message is about in it, since its reader never sees a transcript. " +
  CHAT_THREAD_WORDS +
  SLACK_THREAD_WORDS;

const CHAT_ASK_WORDS =
  "If you need someone to decide, answer, approve, or do something, even a small question, add an ask to that message rather than asking in its words alone: " +
  "it stands on the message in your chat and in their Inbox, and their answer reaches you as a message naming the message's id as thread_ts, so reply in that thread. " +
  `to is the member the ask waits on, by their [@Name](link) mention as ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} answers it, whoever asked for your turn where you leave it out; ` +
  "title names the ask in their Inbox, the text's first line where you leave it out. " +
  askWords("text") +
  `Withdraw an ask you no longer need with ${INBOX_TOOL.WITHDRAW}, its key the message's id.`;

export const SEND_TO_USER_TOOL = {
  name: AGENT_TOOL.SEND_TO_USER,
  description: `${SEND_TO_USER_WORDS} ${CHAT_ASK_WORDS}`,
  inputSchema: SEND_TO_USER_INPUT,
} as const;

export function sendToUserToolOf(on: { readonly inboxOn: boolean }) {
  if (on.inboxOn) return SEND_TO_USER_TOOL;

  return { ...SEND_TO_USER_TOOL, description: SEND_TO_USER_WORDS };
}

export const MANAGER_POST_THREAD_TOOL = {
  name: INBOX_TOOL.POST,
  description:
    `Ask in your chat, as ${AGENT_TOOL.SEND_TO_USER} with an ask does; where ${AGENT_TOOL.SEND_TO_USER} takes ask, to, and title, use it instead. ` +
    "body is sent as a message of your chat, in the thread of the message whose id key names, else at the chat's root, " +
    "with ask, to, and title on it as on that message: its ask waits on them in their Inbox, keyed by the message's id from then on. " +
    "A post without ask is a plain message. Where key names an Inbox thread you posted before, the post goes on that thread instead. " +
    "The call answers with the message's id and its ask, or with that thread.",
  inputSchema: inboxThreadPostInputSchema,
} as const;

function readSend(input: UnparsedWireValue): Result.Result<typeof SEND_TO_USER_INPUT.Type, string> {
  const read = readInput(input);

  if (Result.isSuccess(read)) return Result.succeed(read.success);
  const text = isRecord(input) ? input.text : undefined;

  if (Predicate.isString(text) && text.trim().length > SEND_TO_USER_CHARS) {
    return Result.fail(SEND_TO_USER_REFUSAL.TOO_LONG(text.trim().length));
  }

  return Result.fail(SEND_TO_USER_REFUSAL.UNREADABLE);
}

const stampedSaid = (managerId: string, answer: WireRecord) =>
  Clock.currentTimeMillis.pipe(
    Effect.flatMap((now) => stampAgentSaid(managerId, new Date(now))),
    Effect.tapError(logStoreFailure),
    Effect.ignore,
    Effect.as(answer),
  );

function titleOf(text: string): string {
  const line = (text.split("\n").find((each) => each.trim() !== "") ?? text).replace(/\s+/gu, " ");

  return cutLine(line.trim(), INBOX_BOUNDS.MAX_TITLE_CHARS);
}

function chatWordsOf(text: string, cut: ReadonlySet<string>): PicturesCut {
  return cut.size === 0
    ? { text, places: new Map() }
    : trimmedWithoutPictures(text, (destination) => cut.has(destination));
}

function placedAttachment(picture: ChatPicture, places: PicturesCut["places"]) {
  const at = places.get(picture.path);

  return at === undefined || !("id" in picture.attachment)
    ? picture.attachment
    : { ...picture.attachment, at };
}

function altsOf(text: string): ReadonlyMap<string, string> {
  const alts = new Map<string, string>();

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    const destination = inboxPictureDestination(match[2] ?? "");

    if (insideCode(text, match.index) || alts.has(destination)) continue;
    alts.set(destination, (match[1] ?? "").replace(/\\(.)/gu, "$1").trim());
  }

  return alts;
}

function phoneBytesOf(file: {
  readonly mp4Bytes?: Uint8Array | undefined;
  readonly stored?: StoredAttachment | undefined;
}): Effect.Effect<Uint8Array | undefined, BlobStoreFailure> {
  const phone = file.stored?.phone;

  if (file.mp4Bytes !== undefined || phone === undefined) return Effect.succeed(file.mp4Bytes);

  return Effect.map(
    attachmentBytes({ kind: ATTACHMENT_BODY.STORED, blobKey: phone.blobKey }),
    Option.getOrUndefined,
  );
}

function chatPictureOf(
  file: InboxBodyPicture,
  keptElsewhere: boolean,
): Effect.Effect<PictureToKeep | undefined, BlobStoreFailure, AttachmentUploads> {
  const sample = sampleOf(file);
  const sniffed = sniffMediaType(sample);
  const measured = sniffed === undefined ? undefined : measuredMedia(sample, sniffed);

  if (measured === undefined) return Effect.succeed(undefined);

  if ("landed" in file) {
    const stored = keptElsewhere
      ? copyAttachment(file.stored, measured.contentType)
      : Effect.succeed(file.stored);

    return Effect.map(stored, (each) => ({
      stored: each,
      sha256: file.landed.sha256,
      ...measured,
    }));
  }

  return Effect.flatMap(phoneBytesOf(file), (mp4Bytes) =>
    pictureToKeep({ bytes: file.bytes, mp4Bytes, ...measured }),
  );
}

interface ChatPicture {
  readonly path: string;
  readonly attachment: ManagerChatAttachment;
}

function chatAttachmentsOf(
  target: ConversationTarget,
  text: string,
  files: readonly InboxBodyPicture[],
  keptElsewhere: boolean,
) {
  return Effect.gen(function* () {
    const drawn: { readonly path: string; readonly picture: PictureToKeep }[] = [];

    for (const file of files) {
      const picture = yield* chatPictureOf(file, keptElsewhere);

      if (picture !== undefined) drawn.push({ path: file.path, picture });
    }

    if (drawn.length === 0) return Option.some([]);
    const alts = altsOf(text);

    const kept = yield* keepStoredPictures(
      target,
      drawn.map((each) => each.picture),
    );

    return Option.map(kept, (pictures) =>
      pictures.map(({ id, mediaType, width, height, byteCount }, index): ChatPicture => {
        const path = drawn[index]?.path ?? "";
        const caption = alts.get(path) ?? "";
        const picture: ManagerChatAttachment = { id, mediaType, width, height, byteCount };

        return { path, attachment: caption === "" ? picture : { ...picture, caption } };
      }),
    );
  });
}

const SLACK_PICTURE_NAME = "picture";

const SLACK_EXTENSION: ReadonlyMap<string, string> = new Map(Object.entries(MEDIA_EXTENSION));

function slackPictureOf(
  conversationId: string,
  attachment: ManagerChatAttachment,
  number: number,
): Effect.Effect<readonly SlackUpload[], StoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const extension = SLACK_EXTENSION.get(attachment.mediaType);

    if (!("id" in attachment) || extension === undefined) return [];
    const stored = yield* readConversationPicture(conversationId, attachment.id);

    if (Option.isNone(stored)) return [];
    const bytes = yield* attachmentBytes(stored.value.body);

    if (Option.isNone(bytes) || bytes.value.byteLength > SANDBOX_DOOR_MAX_BYTES) return [];
    const title = attachment.caption ?? attachment.name;

    return [
      {
        name: `${SLACK_PICTURE_NAME}-${number}.${extension}`,
        ...(title === undefined || title === "" ? undefined : { title }),
        bytes: bytes.value,
      },
    ];
  });
}

function sharedInSlack(text: string, pictures: readonly ChatPicture[]): readonly ChatPicture[] {
  return pictures
    .flatMap((each) =>
      descriptionAttachmentOf(each.path) === undefined
        ? [{ each, at: text.indexOf(each.path) }]
        : [],
    )
    .sort((one, other) => one.at - other.at)
    .map(({ each }) => each);
}

function slackPicturesOf(conversationId: string, pictures: readonly ChatPicture[]) {
  return Effect.map(
    Effect.forEach(pictures, (picture, index) =>
      slackPictureOf(conversationId, picture.attachment, index + 1).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed((): readonly SlackUpload[] => []),
      ),
    ),
    (each) => each.flat(),
  );
}

function posterOf(manager: Agent): ThreadPoster {
  const { userId, taskId, id: agentId, organizationId, conversationId, managerRole } = manager;

  return {
    userId,
    taskId,
    agentId,
    organizationId,
    conversationId,
    ...(managerRole == null ? undefined : { managerRole }),
  };
}

function chatSendOf(post: WireRecord, threadTs: string | undefined): WireRecord {
  const asked = post.ask === undefined ? [] : ASK_KEYS.filter((key) => post[key] !== undefined);

  return {
    text: post.body ?? null,
    ...(threadTs === undefined ? undefined : { thread_ts: threadTs }),
    ...Object.fromEntries(asked.map((key) => [key, post[key] ?? null])),
  };
}

export function runSendToUser(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices | SlackBot> {
  const read = readSend(input);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(read.failure));

  const manager = callerAgent(call.caller);

  if (manager?.kind !== AGENT_KIND.MANAGER) {
    return Effect.succeed(agentToolRejected(SEND_TO_USER_REFUSAL.NOT_MANAGER));
  }

  const target = { userId: manager.userId, conversationId: manager.conversationId };
  const { text, thread_ts: threadTs, ask, to, title, replaces } = read.success;

  if (ask === undefined && (to !== undefined || title !== undefined)) {
    return Effect.succeed(agentToolRejected(SEND_TO_USER_REFUSAL.UNASKED));
  }

  const said = {
    clientKey: call.clientKey,
    ...(threadTs === undefined ? undefined : { inReplyTo: threadTs }),
  };

  const poster = posterOf(manager);

  return Effect.gen(function* () {
    const handed = yield* readNativeTurnHanded(target);

    if (handed.spoken === true && ask === undefined) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.SPOKEN);
    }

    if (ask !== undefined && !(yield* experimentsOnIn(manager)).inboxOn) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.NO_INBOX);
    }

    const sentBefore = yield* readManagerChatMessageByKey(
      manager.userId,
      manager.id,
      call.clientKey,
    );

    const askedBefore = Option.isSome(sentBefore)
      ? Option.isSome(yield* agentInboxItemOfKey(poster, sentBefore.value.id))
      : false;

    const standing =
      ask === undefined || threadTs === undefined || askedBefore
        ? undefined
        : yield* openAskStanding(poster, threadTs, replaces);

    if (standing !== undefined) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.ASK_REFUSED(standing));
    }

    const asked =
      ask === undefined
        ? undefined
        : yield* readyChatAsk(
            poster,
            input,
            {
              title: title ?? titleOf(text),
              body: text,
              ask,
              ...(to === undefined ? undefined : { to }),
            },
            sandbox,
          );

    if (asked !== undefined && Result.isFailure(asked)) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.ASK_REFUSED(asked.failure));
    }

    const files =
      asked === undefined ? yield* readableBodyFiles(poster, text, sandbox) : asked.success.files;

    const chatPictures =
      files.length === 0 || Option.isSome(sentBefore)
        ? Option.some([])
        : yield* chatAttachmentsOf(target, text, files, asked !== undefined);

    if (Option.isNone(chatPictures)) return agentToolRejected(SEND_TO_USER_REFUSAL.FULL);

    const pictures = Option.getOrElse(chatPictures, () => []);

    const cut = chatWordsOf(
      text,
      asked === undefined
        ? new Set(pictures.map((each) => each.path))
        : new Set([...inboxSandboxPicturePaths(text), ...keptAddressesIn(text)]),
    );

    const attachments = pictures.map((each) => placedAttachment(each, cut.places));
    const words = cut.text;

    const written = yield* writeManagerSaid(manager, { ...said, text: words, attachments });

    if (written.kind === MANAGER_SAID.NO_THREAD) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.NO_THREAD(threadTs ?? ""));
    }

    if (written.kind !== MANAGER_SAID.KEPT) return agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT);

    const answer: WireRecord = {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      message_id: written.id,
      thread_ts: written.threadRoot,
    };

    const posted =
      asked === undefined ? undefined : yield* postChatAsk(poster, written.id, asked.success);

    const inSlack =
      written.threadRoot !== null &&
      !written.repeated &&
      (yield* postChatReplyToSlack(manager, written.threadRoot, words, {
        manager: true,
        messageId: written.id,
        pictures: slackPicturesOf(manager.conversationId, sharedInSlack(text, pictures)),
      }));

    const mirrored: WireRecord = inSlack ? { ...answer, slack: SLACK_MIRRORED } : answer;

    if (posted === undefined) return yield* stampedSaid(manager.id, mirrored);

    const withAsk: WireRecord =
      posted.status === ACTION_RESULT_STATUS.ACCEPTED
        ? {
            ...mirrored,
            ask: { id: posted.thread.id, key: posted.thread.key, status: posted.thread.status },
            ...(posted.note === undefined ? undefined : { note: posted.note }),
          }
        : { ...mirrored, ask_refused: posted.reason };

    return yield* stampedSaid(manager.id, withAsk);
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT)),
  );
}

export function runManagerPost(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord | InboxWriteResult, never, DatabaseServices | SlackBot> {
  const read = readPost(input);
  const manager = callerAgent(call.caller);

  if (Result.isFailure(read) || !isRecord(input)) {
    return Effect.succeed(agentToolRejected(INBOX_REFUSAL.UNREADABLE_POST));
  }

  if (manager?.kind !== AGENT_KIND.MANAGER) {
    return Effect.succeed(agentToolRejected(SEND_TO_USER_REFUSAL.NOT_MANAGER));
  }

  const { key } = read.success;
  const poster = posterOf(manager);

  return Effect.gen(function* () {
    const message = yield* readManagerChatMessage(manager.userId, manager.id, key);

    if (Option.isSome(message)) return yield* runSendToUser(call, chatSendOf(input, key), sandbox);

    const standing = yield* agentInboxItemOfKey(poster, key);

    if (Option.isSome(standing)) return yield* postToInbox(poster, input, sandbox);

    return yield* runSendToUser(call, chatSendOf(input, yield* turnThreadOf(manager)), sandbox);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT)),
  );
}
