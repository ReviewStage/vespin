/**
 * send-to-user-tool.ts -- `chat_send`, a Manager's one way to reach people: a message in the chat its page draws.
 *
 * A Manager's page draws no transcript: it is a chat between the people who
 * can open the Manager and the Manager itself, in which their lines stand as
 * they sent them and the Manager's words are the input of its `chat_send`
 * calls alone, beside the sets its `show_media` calls showed. The call's
 * input stays in the transcript as every call's does, where today's panel
 * reads it as the Manager's message, and the message is also written as a
 * row of the Manager's chat before the call answers (`manager-chat-row.ts`),
 * under the call's key, and answered by the row's id. A message may carry
 * an ask, as `inbox_post`'s, for a person to decide, do, or answer: it is
 * read whole first, so a refused ask sends nothing, and once the row
 * stands it is posted as the Manager's Inbox thread keyed by the row's id
 * (`inbox.ts`'s `postChatAsk`), which is how every client finds the ask on
 * its message, and through which its answer, push, unread, and reminders
 * work as any thread's do. The pictures a message's words draw are cut out
 * of the chat's copy of them and kept again beside the Manager's transcript,
 * as a set it shows is, so its message carries them as its own files, ask or
 * none; an ask's Inbox copy keeps its own, and a picture of a message with
 * no ask that does not read stays in its words as written. This door holds the input to its bound and
 * refuses what is not one, a caller that is no Manager, or a send on a
 * spoken turn, whose reply is its plain text the voice says, unless it
 * carries an ask.
 *
 * A Manager's `inbox_post` comes through here too (`runManagerPost`): a
 * Manager's harness reads its tool list as its launch begins, but its
 * model may still hold the words of the launch its session began in,
 * which named `inbox_post` and a `chat_send` that took no ask, so it is
 * listed and taken still, and lands as `chat_send` with its ask does, but
 * on a thread it posted before it asked in its chat, which goes on as it
 * did.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { stampAgentSaid } from "@repo/database/models/agent-chat-reads";
import type { Agent } from "@repo/database/models/agent-store";
import { ATTACHMENT_BODY } from "@repo/database/models/attachment-body";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  INBOX_PICTURE_IN_WORDS,
  inboxPictureDestination,
  inboxSandboxPicturePaths,
  withoutPictures,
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
import { agentInboxItemOfKey, type InboxBodyPicture } from "../../inbox/inbox-store.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import { keepPictureBytes, type PictureBytes } from "../../storage/attachment-keeps.js";
import { withAttachmentUploads } from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { type AgentCall, agentToolRejected, callerAgent } from "../agent-tools.js";
import { experimentsOnIn } from "../workspace-experiment-on.js";
import {
  askWords,
  INBOX_REFUSAL,
  type InboxWriteResult,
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
import { readNativeTurnHanded } from "./turn-message.js";

/** The most characters one message may spell. */
const SEND_TO_USER_CHARS = 8_000;

/** The most characters the id of the thread a reply names may spell: a message's id, with room to spare. */
const SEND_TO_USER_ID_CHARS = 200;

/** Why `chat_send` was refused, in words the model can act on. */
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
});

const readInput = Schema.decodeUnknownResult(SEND_TO_USER_INPUT);

const readPost = readEither(inboxThreadPostInputSchema, { excess: EXCESS_KEYS.DROP });

/** What of a Manager's `inbox_post` stands on its message only beside an ask, since to and title name an ask's. */
const ASK_KEYS = ["ask", "to", "title"] as const;

/** How `chat_send` threads its replies, in Charles's words. */
const CHAT_THREAD_WORDS =
  "Reply in threads. When you answer or follow up on a message, set thread_ts to its thread's " +
  "parent message id. Leave thread_ts out only to bring up something new.";

/** What `chat_send` says of the chat, whether or not the Manager posts threads. */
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
  CHAT_THREAD_WORDS;

/**
 * How a Manager asks a person something: as an ask on its message, never in
 * its words alone, even a small question, so it stands in their Inbox and
 * waits on them there (Dean, Nov 23, 2026; widened to every ask by Charles,
 * Nov 25, 2026).
 */
const CHAT_ASK_WORDS =
  "If you need someone to decide, answer, approve, or do something, even a small question, add an ask to that message rather than asking in its words alone: " +
  "it stands on the message in your chat and in their Inbox, and their answer reaches you as a message naming the message's id as thread_ts, so reply in that thread. " +
  `to is the member the ask waits on, by their [@Name](link) mention as ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} answers it, whoever asked for your turn where you leave it out; ` +
  "title names the ask in their Inbox, the text's first line where you leave it out. " +
  askWords("text") +
  `Withdraw an ask you no longer need with ${INBOX_TOOL.WITHDRAW}, its key the message's id.`;

/** `chat_send` as a Manager is offered it: its name, its words, and its input. */
export const SEND_TO_USER_TOOL = {
  name: AGENT_TOOL.SEND_TO_USER,
  description: `${SEND_TO_USER_WORDS} ${CHAT_ASK_WORDS}`,
  inputSchema: SEND_TO_USER_INPUT,
} as const;

/**
 * `chat_send` in the words of the Manager's standing: its ask named only
 * where the member its asks would wait on keeps an Inbox, so a Manager
 * with none is told of no ask.
 */
export function sendToUserToolOf(on: { readonly inboxOn: boolean }) {
  if (on.inboxOn) return SEND_TO_USER_TOOL;

  return { ...SEND_TO_USER_TOOL, description: SEND_TO_USER_WORDS };
}

/**
 * `inbox_post` as a Manager is listed it: its input as every agent's, in
 * words pointing it at `chat_send`'s ask, which it lands as
 * (`runManagerPost`). Note that it is listed still because a session begun
 * before that ask may know of no other way to ask, and its harness passes
 * on no call of a tool its list leaves out.
 */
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

/** The call's input read, its refusal naming the one thing wrong. */
function readSend(input: UnparsedWireValue): Result.Result<typeof SEND_TO_USER_INPUT.Type, string> {
  const read = readInput(input);

  if (Result.isSuccess(read)) return Result.succeed(read.success);
  const text = isRecord(input) ? input.text : undefined;

  if (Predicate.isString(text) && text.trim().length > SEND_TO_USER_CHARS) {
    return Result.fail(SEND_TO_USER_REFUSAL.TOO_LONG(text.trim().length));
  }

  return Result.fail(SEND_TO_USER_REFUSAL.UNREADABLE);
}

/** The Manager's last word stamped as now, and the call taken; a stamp that fails is logged and the message still taken, since it stands in the transcript whatever the row says. */
const stampedSaid = (managerId: string, answer: WireRecord) =>
  Clock.currentTimeMillis.pipe(
    Effect.flatMap((now) => stampAgentSaid(managerId, new Date(now))),
    Effect.tapError(logStoreFailure),
    Effect.ignore,
    Effect.as(answer),
  );

/** The title an ask's thread takes where the Manager names none: its message's first line, cut to a title's bound, never inside a link (`cutLine`). */
function titleOf(text: string): string {
  const line = (text.split("\n").find((each) => each.trim() !== "") ?? text).replace(/\s+/gu, " ");

  return cutLine(line.trim(), INBOX_BOUNDS.MAX_TITLE_CHARS);
}

/**
 * An ask's words as the chat keeps them: every picture its Inbox copy reads
 * as a file of its message (a sandbox path, a shown id, or a description
 * picture's address) cut out, since the chat's row carries them as its own
 * files (`chatAttachmentsOf`) and its words would draw a dead label; the
 * Inbox copy keeps them whole.
 */
function chatWordsOf(text: string): string {
  const read = new Set([...inboxSandboxPicturePaths(text), ...keptAddressesIn(text)]);

  return read.size === 0
    ? text
    : withoutPictures(text, (destination) => read.has(destination)).trim();
}

/** The alt text each picture the words draw is written with, by its destination, the first drawn under each; a picture in code is none. */
function altsOf(text: string): ReadonlyMap<string, string> {
  const alts = new Map<string, string>();

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    const destination = inboxPictureDestination(match[2] ?? "");

    if (insideCode(text, match.index) || alts.has(destination)) continue;
    alts.set(destination, (match[1] ?? "").replace(/\\(.)/gu, "$1").trim());
  }

  return alts;
}

/**
 * The copy for a phone of a file an ask's words draw: the bytes handed in
 * with it, else those its sandbox already put in the store beside its own,
 * as a fresh WebM recording or Ogg clip keeps them; none where it has none
 * or the store no longer holds them, which a phone then falls back from.
 */
function phoneBytesOf(
  file: InboxBodyPicture,
): Effect.Effect<Uint8Array | undefined, BlobStoreFailure> {
  const phone = file.stored?.phone;

  if (file.mp4Bytes !== undefined || phone === undefined) return Effect.succeed(file.mp4Bytes);

  return Effect.map(
    attachmentBytes({ kind: ATTACHMENT_BODY.STORED, blobKey: phone.blobKey }),
    Option.getOrUndefined,
  );
}

/** A file an ask's words draw as the chat keeps a picture, a recording, or a clip, measured from its bytes, with its copy for a phone; nothing for a PDF, which the chat draws none of. */
function chatPictureOf(
  file: InboxBodyPicture,
): Effect.Effect<PictureBytes | undefined, BlobStoreFailure> {
  const sniffed = sniffMediaType(file.bytes);
  const measured = sniffed === undefined ? undefined : measuredMedia(file.bytes, sniffed);

  if (measured === undefined) return Effect.succeed(undefined);

  return Effect.map(phoneBytesOf(file), (mp4Bytes) => ({
    bytes: file.bytes,
    mp4Bytes,
    ...measured,
  }));
}

/** A picture a message's words draw, kept as a file of its message, by the destination its words draw it from. */
interface ChatPicture {
  readonly path: string;
  readonly attachment: ManagerChatAttachment;
}

/**
 * The pictures a message's words draw, kept again beside the Manager's
 * transcript as the files of its chat message, each captioned with its alt
 * text, as a set it shows is. Note that each is put in the store under an
 * id of its own rather than sharing the one it was read from, because a
 * row's delete removes the objects under its keys, its copy for a phone
 * with it; and that a transcript with no room for them leaves the message
 * with none, its words then standing as written.
 */
function chatAttachmentsOf(
  target: ConversationTarget,
  text: string,
  files: readonly InboxBodyPicture[],
) {
  return Effect.gen(function* () {
    const drawn: { readonly path: string; readonly picture: PictureBytes }[] = [];

    for (const file of files) {
      const picture = yield* chatPictureOf(file);

      if (picture !== undefined) drawn.push({ path: file.path, picture });
    }

    if (drawn.length === 0) return [];
    const alts = altsOf(text);

    const kept = yield* keepPictureBytes(
      target,
      drawn.map((each) => each.picture),
    );

    if (Option.isNone(kept)) return [];

    return kept.value.map(({ id, mediaType, width, height, byteCount }, index): ChatPicture => {
      const path = drawn[index]?.path ?? "";
      const caption = alts.get(path) ?? "";
      const picture: ManagerChatAttachment = { id, mediaType, width, height, byteCount };

      return { path, attachment: caption === "" ? picture : { ...picture, caption } };
    });
  });
}

/** The Manager as its ask's thread is posted as: its account, task, id, conversation, workspace, and the part it plays for its member. */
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

/**
 * A Manager's `inbox_post` as `chat_send` takes it: its body as the text,
 * the thread given, and its ask, to, and title as it spelled them, so
 * `chat_send` reads them whole as its own, but only beside an ask.
 */
function chatSendOf(post: WireRecord, threadTs: string | undefined): WireRecord {
  const asked = post.ask === undefined ? [] : ASK_KEYS.filter((key) => post[key] !== undefined);

  return {
    text: post.body ?? null,
    ...(threadTs === undefined ? undefined : { thread_ts: threadTs }),
    ...Object.fromEntries(asked.map((key) => [key, post[key] ?? null])),
  };
}

/** One call of `chat_send`: taken where its input holds to its bound and a Manager calls it on a typed turn, its ask read whole first where it carries one, its row written to the chat and its id answered, and then its ask posted under that id; refused with why otherwise. */
export function runSendToUser(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const read = readSend(input);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(read.failure));

  const manager = callerAgent(call.caller);

  if (manager?.kind !== AGENT_KIND.MANAGER) {
    return Effect.succeed(agentToolRejected(SEND_TO_USER_REFUSAL.NOT_MANAGER));
  }

  const target = { userId: manager.userId, conversationId: manager.conversationId };
  // Note that a session from before STAG-6962 may still send reply_broadcast, which the schema no longer names and the decode drops.
  const { text, thread_ts: threadTs, ask, to, title } = read.success;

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

    // Note that a spoken turn's reply is its plain text, which the voice says, so it sends nothing but an ask, which waits on a person in their Inbox (`turn-context.ts`).
    if (handed.spoken === true && ask === undefined) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.SPOKEN);
    }

    if (ask !== undefined && !(yield* experimentsOnIn(manager)).inboxOn) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.NO_INBOX);
    }

    // Note that the ask is read whole before the row is written, so an ask refused sends nothing.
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

    // Note that the pictures its words draw stand as its own files, ask or none, as a set it shows does: an ask's read with it, any other's each that reads.
    const files =
      asked === undefined ? yield* readableBodyFiles(poster, text, sandbox) : asked.success.files;

    const pictures = files.length === 0 ? [] : yield* chatAttachmentsOf(target, text, files);
    const attachments = pictures.map((each) => each.attachment);
    const kept = new Set(pictures.map((each) => each.path));

    // Note that an ask's words lose every picture its Inbox copy keeps, and a plain message's only those it now carries, so one that did not read stands as written.
    const words =
      asked === undefined
        ? kept.size === 0
          ? text
          : withoutPictures(text, (destination) => kept.has(destination)).trim()
        : chatWordsOf(text);

    // Note that the row is written before the call answers, so the id answered names a message that stands.
    const written = yield* writeManagerSaid(manager, { ...said, text: words, attachments });

    // Note that a reply's id names the thread it stands in, as Slack takes it, so only an id the chat does not hold is refused.
    if (written.kind === MANAGER_SAID.NO_THREAD) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.NO_THREAD(threadTs ?? ""));
    }

    if (written.kind !== MANAGER_SAID.KEPT) return agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT);

    const answer: WireRecord = {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      message_id: written.id,
      thread_ts: written.threadRoot,
    };

    if (asked === undefined) return yield* stampedSaid(manager.id, answer);
    const posted = yield* postChatAsk(poster, written.id, asked.success);

    // Note that the message stands whatever the store says of its ask, so a refused ask is told beside its id, to be asked again in its thread.
    const withAsk: WireRecord =
      posted.status === ACTION_RESULT_STATUS.ACCEPTED
        ? {
            ...answer,
            ask: { id: posted.thread.id, key: posted.thread.key, status: posted.thread.status },
            ...(posted.note === undefined ? undefined : { note: posted.note }),
          }
        : { ...answer, ask_refused: posted.reason };

    return yield* stampedSaid(manager.id, withAsk);
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT)),
  );
}

/**
 * One call of a Manager's `inbox_post`, under the call's key: where its key
 * names a message of its chat, a chat ask's own key among them, a reply in
 * that message's thread; where it names a thread the Manager posted before
 * it asked in its chat, a post on that thread as every post on it was
 * (`postToInbox`); and otherwise a reply in the thread the turn answers
 * where every person's message it took stands in one (`turnThreadOf`), else
 * a message at the chat's root. A message
 * lands as `chat_send` with its ask does (`runSendToUser`), its ask one
 * Inbox thread keyed by the message's id, never a thread under its own key
 * as well. Note that a call made again under the key lands as the message
 * and thread it landed as, so nothing is posted twice; refused with
 * inbox_post's own words where it does not read as a post.
 */
export function runManagerPost(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord | InboxWriteResult, never, DatabaseServices> {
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

    // Note that the chat is read first, since a chat ask's thread is keyed by its message's id, and a post under that key is a reply in the chat.
    const standing = yield* agentInboxItemOfKey(poster, key);

    if (Option.isSome(standing)) return yield* postToInbox(poster, input, sandbox);

    // Note that a post under a fresh key lands in the thread the turn answers, as the Manager's chat_send in that turn would, since inbox_post names no thread of its own.
    return yield* runSendToUser(call, chatSendOf(input, yield* turnThreadOf(manager)), sandbox);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT)),
  );
}
