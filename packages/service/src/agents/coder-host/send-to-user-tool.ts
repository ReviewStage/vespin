import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import {
  ATTACHMENT_BODY,
  postableMedia,
  type StoredAttachment,
} from "@repo/database/models/attachment-body";
import {
  keepConversationPictures,
  type PictureToKeep,
  readConversationPicture,
} from "@repo/database/models/conversation-pictures";
import {
  readManagerChatMessageByKey,
  readRunningTurnCallThread,
} from "@repo/database/models/manager-chat-messages";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  CONVERSATION_MEDIA_TYPE,
  isVideoType,
  type KeptPicture,
  MEDIA_EXTENSION,
} from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import {
  INBOX_PICTURE_IN_WORDS,
  inboxPictureDestination,
  inboxSandboxPicturePaths,
  type PicturesCut,
  trimmedWithoutPictures,
} from "@repo/features/inbox-attachment-link";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_TOOL,
  type InboxAskPosted,
  inboxThreadPostInputSchema,
} from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_INTENT,
  type ManagerChatAttachment,
  type ManagerChatIntent,
  managerChatIntentSchema,
} from "@repo/features/manager-chat-live";
import { measuredMedia, sniffMediaType } from "@repo/features/media-signature";
import { insideCode } from "@repo/features/mention-link";
import { cutLine } from "@repo/features/plain-words";
import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import { isLowercaseUuid, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, isRecord, type UnparsedWireValue } from "../../core.js";
import { afterResponse } from "../../http/after-response.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  agentInboxItemOfKey,
  type InboxBodyPicture,
  type KeptRecordingPair,
  sampleOf,
} from "../../inbox/inbox-store.js";
import { noticeManagerSaid } from "../../push/inbox-pushes.js";
import {
  burnedKeptRecording,
  keptFromSlack,
  readSharedKeptMedia,
} from "../../slack/kept-recording-burn.js";
import type { SlackBot, SlackUpload } from "../../slack/slack-bot.js";
import { managerWordsNamed, postChatReplyToSlack } from "../../slack/slack-chat-mirror.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import { pictureToKeep } from "../../storage/attachment-keeps.js";
import {
  type AttachmentUploads,
  copyAttachment,
  withAttachmentUploads,
} from "../../storage/attachment-uploads.js";
import { type BlobStoreFailure, isBlobStoreUnconfigured } from "../../storage/blob-store.js";
import {
  type AgentCall,
  agentToolRejected,
  callerAgent,
  FROM_MESSAGE_INPUT,
  NEW_THREAD,
} from "../agent-tools.js";
import { agentViewer } from "../answer-reach.js";
import { keepForwardedCopies, keepLinkedCopies } from "../message-quotes.js";
import { SANDBOX_DOOR_MAX_BYTES } from "../workspace-mcp/sandbox-door.js";
import { FORWARD_INPUT, forwardAsked, readForwards, withForwards } from "./forwarded-messages.js";
import { causeOfCall } from "./from-message.js";
import {
  askWords,
  bodyFiles,
  type EmbedTerms,
  openAskStanding,
  pictureWords,
  placeChatAsk,
  placeChatNotice,
  postChatAsk,
  readiedPost,
  type ThreadPoster,
} from "./inbox.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { keptAddressesIn } from "./inbox-kept-picture.js";
import { MANAGER_SAID, writeManagerSaid } from "./manager-chat-row.js";
import { chatAttachmentOf } from "./show-media.js";
import { readNativeTurnHanded } from "./turn-message.js";

const SEND_TO_USER_CHARS = 8_000;

const SEND_TO_USER_ID_CHARS = 200;

export const RETIRED_SEND_KEYS = ["thread_ts"] as const;

const UNASKED_INTENTS: readonly ManagerChatIntent[] = [
  MANAGER_CHAT_INTENT.ANSWER,
  MANAGER_CHAT_INTENT.RESULT,
  MANAGER_CHAT_INTENT.ALERT,
  MANAGER_CHAT_INTENT.QUIET,
];

const SEND_TO_USER_REFUSAL = {
  UNREADABLE: "Not sent: pass text, the message's words in Markdown; nothing else is read.",
  TOO_LONG: (length: number) =>
    `Not sent: text is ${length} characters, over the ${SEND_TO_USER_CHARS} one message may spell; say it shorter, or in two messages.`,
  TWO_PLACES: `thread_ts is the old name of thread: pass thread alone, a parent message's id or "${NEW_THREAD}", and leave thread_ts out.`,
  NO_PLACE: `thread is required: pass "<parent_message_id>" to reply in that message's thread, or "${NEW_THREAD}" to start a new topic at the top of your chat.`,
  NO_INTENT: `intent is required without an ask: pass one of ${UNASKED_INTENTS.map((intent) => `"${intent}"`).join(", ")}.`,
  NO_ADDRESSEE: `to is required unless intent is "${MANAGER_CHAT_INTENT.QUIET}": pass the member the message is for by their mention link, [@Name](link), as the line they sent you, your instructions, or ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} writes it.`,
  QUIET_ADDRESSEE: `a "${MANAGER_CHAT_INTENT.QUIET}" message takes no to, since it reaches no one's Inbox: leave to out, or pass the intent the message has for them.`,
  UNASKED_TITLE: "title names an ask's thread: add the ask, or leave title out.",
  NOT_MANAGER: "Not sent: only a Manager sends to its chat.",
  SPOKEN:
    "You're on a call: answer in plain text; the voice will say it. Send only a message with an ask for a person here.",
  UNKEPT: "Not sent: the message could not be kept just now. The call may be made again.",
  UNCONFIGURED:
    "Not sent: file storage is not configured on this server, so no message can carry a picture, a recording, or a sound clip. Do not retry with one; send the words as plain text.",
  NO_THREAD: (id: string) =>
    `Not sent: No message in your chat has the id ${id}. Use chat_read_messages or chat_search to find message ids.`,
  ASK_REFUSED: (reason: string) => `Not sent: its ask was refused. ${reason}`,
  ADDRESSEE_REFUSED: (reason: string) => `Not sent: its to was refused. ${reason}`,
} as const;

const SEND_TO_USER_INPUT = Schema.Struct({
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(SEND_TO_USER_CHARS)),
    "One message in Markdown: a line or two making one point, with mention links for what they can open.",
  ),
  thread: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(SEND_TO_USER_ID_CHARS)),
    `The parent message's id, to reply in its thread, or "${NEW_THREAD}", only for a new topic.`,
  ),
  forward: FORWARD_INPUT,
  intent: describeWire(
    managerChatIntentSchema,
    `What the message is for, as your instructions say: \`${MANAGER_CHAT_INTENT.QUIET}\` while work is queued, waiting, or under way, \`${MANAGER_CHAT_INTENT.ANSWER}\` or \`${MANAGER_CHAT_INTENT.RESULT}\` only once you have it to give; \`${MANAGER_CHAT_INTENT.ASK}\` always with an ask, and never without one.`,
  ),
  ask: inboxThreadPostInputSchema.fields.ask,
  to: Schema.optionalKey(
    describeWire(
      inboxThreadPostInputSchema.fields.to.schema,
      `The member the message is for, by their [@Name](link). Required unless intent is \`${MANAGER_CHAT_INTENT.QUIET}\`, which takes none.`,
    ),
  ),
  title: inboxThreadPostInputSchema.fields.title,
  replaces: inboxThreadPostInputSchema.fields.replaces,
  fromMessage: FROM_MESSAGE_INPUT,
});

const NOTICED_INTENTS: ReadonlySet<ManagerChatIntent> = new Set([
  MANAGER_CHAT_INTENT.ANSWER,
  MANAGER_CHAT_INTENT.RESULT,
  MANAGER_CHAT_INTENT.ALERT,
]);

const readInput = Schema.decodeUnknownResult(SEND_TO_USER_INPUT);

const CHAT_EMBEDS: EmbedTerms = { lead: "Not sent:", pdf: false };

const CHAT_THREAD_WORDS =
  "Follow up on a message in its thread: thread is the top-level message's id, or the id of the thread it is in.";

const SLACK_THREAD_WORDS =
  " A thread that mirrors a Slack thread carries messages both ways, " +
  `so reply here rather than with ${AGENT_TOOL.SEND_SLACK_MESSAGE}.`;

const SLACK_MIRRORED = "Also posted in the Slack thread this thread mirrors.";

const SEND_TO_USER_WORDS =
  "Send a message to your chat, the only way your words reach people: they never see your plain text or tool calls. " +
  "Call it to answer, report what's done, or say what you're waiting on; " +
  `for an acknowledgment with nothing new, react 👍 with ${AGENT_TOOL.REACT_CHAT} instead. ` +
  "Write like a coworker on Slack: one short point a message, no greeting, filler, or recap, and no headers or long lists unless needed. " +
  pictureWords({ pdf: false }) +
  "Embed any picture you refer to. " +
  CHAT_THREAD_WORDS +
  SLACK_THREAD_WORDS;

const CHAT_TO_WORDS =
  `Name the member each message is for in to, save a ${MANAGER_CHAT_INTENT.QUIET} one: ` +
  "their [@Name](link), as the line they sent you, your instructions, " +
  `or ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} writes it.`;

const CHAT_ASK_WORDS =
  "Whenever you need someone to decide, answer, approve, or do something, even a small question, attach an ask rather than asking in prose: " +
  "it shows in chat and their Inbox, and their reply arrives in that message's thread. " +
  "title is its name in the Inbox (default: the first line of text). " +
  askWords("text") +
  `Withdraw an ask you no longer need with ${INBOX_TOOL.WITHDRAW} (key = message id).`;

export const SEND_TO_USER_TOOL = {
  name: AGENT_TOOL.SEND_TO_USER,
  description: `${SEND_TO_USER_WORDS} ${CHAT_TO_WORDS} ${CHAT_ASK_WORDS}`,
  inputSchema: SEND_TO_USER_INPUT,
} as const;

function isFilled(value: WireRecord[string] | undefined): boolean {
  return Predicate.isString(value) && value.trim() !== "";
}

export function withThreadNamed(input: UnparsedWireValue): UnparsedWireValue {
  if (!isRecord(input) || input.thread !== undefined || input.thread_ts === undefined) return input;
  const { thread_ts: thread, ...rest } = input;

  return { ...rest, thread };
}

function misfitsOf(input: WireRecord): readonly string[] {
  const { thread, intent, ask, to, title } = input;
  const quiet = ask === undefined && intent === MANAGER_CHAT_INTENT.QUIET;
  const meant = ask !== undefined || UNASKED_INTENTS.some((each) => each === intent);

  const placedTwice = RETIRED_SEND_KEYS.some((key) => input[key] !== undefined);
  const unplaced = isFilled(thread) ? [] : [SEND_TO_USER_REFUSAL.NO_PLACE];

  return [
    ...(placedTwice ? [SEND_TO_USER_REFUSAL.TWO_PLACES] : unplaced),
    ...(meant ? [] : [SEND_TO_USER_REFUSAL.NO_INTENT]),
    ...(quiet || isFilled(to) ? [] : [SEND_TO_USER_REFUSAL.NO_ADDRESSEE]),
    ...(quiet && to !== undefined ? [SEND_TO_USER_REFUSAL.QUIET_ADDRESSEE] : []),
    ...(ask === undefined && title !== undefined ? [SEND_TO_USER_REFUSAL.UNASKED_TITLE] : []),
  ];
}

function readSend(input: UnparsedWireValue): Result.Result<typeof SEND_TO_USER_INPUT.Type, string> {
  if (!isRecord(input)) return Result.fail(SEND_TO_USER_REFUSAL.UNREADABLE);
  const misfits = misfitsOf(input);

  if (misfits.length > 0) return Result.fail(`Not sent: ${misfits.join(" ")}`);
  const forward = forwardAsked(input.forward);

  if (Result.isFailure(forward)) return Result.fail(forward.failure);

  const read = readInput(
    input.ask === undefined ? input : { ...input, intent: MANAGER_CHAT_INTENT.ASK },
  );

  if (Result.isSuccess(read)) return Result.succeed(read.success);
  const { text } = input;

  if (Predicate.isString(text) && text.trim().length > SEND_TO_USER_CHARS) {
    return Result.fail(SEND_TO_USER_REFUSAL.TOO_LONG(text.trim().length));
  }

  return Result.fail(SEND_TO_USER_REFUSAL.UNREADABLE);
}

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

type ChatFile = KeptRecordingPair["before"];

function chatPictureOf(
  file: ChatFile,
  keptElsewhere: boolean,
): Effect.Effect<PictureToKeep | undefined, BlobStoreFailure, AttachmentUploads> {
  const sample = sampleOf(file);
  const sniffed = sniffMediaType(sample);
  const measured = sniffed === undefined ? undefined : measuredMedia(sample, sniffed);

  if (measured === undefined) return Effect.succeed(undefined);
  const marks = file.marks === undefined || file.marks.length === 0 ? {} : { marks: file.marks };

  if ("landed" in file) {
    const stored = keptElsewhere
      ? copyAttachment(file.stored, measured.contentType)
      : Effect.succeed(file.stored);

    return Effect.map(stored, (each) => ({
      stored: each,
      sha256: file.landed.sha256,
      ...measured,
      ...marks,
    }));
  }

  return Effect.flatMap(phoneBytesOf(file), (mp4Bytes) =>
    pictureToKeep({ bytes: file.bytes, mp4Bytes, ...measured, ...marks }),
  );
}

interface ChatPicture {
  readonly path: string;
  readonly attachment: ManagerChatAttachment;
}

interface DrawnChatPicture {
  readonly path: string;
  readonly picture: PictureToKeep;
  readonly pair?:
    | { readonly before: PictureToKeep; readonly labels: Omit<KeptRecordingPair, "before"> }
    | undefined;
}

function drawnChatPictureOf(
  file: InboxBodyPicture,
  keptElsewhere: boolean,
): Effect.Effect<DrawnChatPicture | undefined, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const picture = yield* chatPictureOf(file, keptElsewhere);

    if (picture === undefined) return undefined;

    if (file.pair === undefined) return { path: file.path, picture };
    const { before: beforeFile, ...labels } = file.pair;
    const before = yield* chatPictureOf(beforeFile, keptElsewhere);

    return before === undefined
      ? { path: file.path, picture }
      : { path: file.path, picture, pair: { before, labels } };
  });
}

function chatAttachmentsOf(
  target: ConversationTarget,
  text: string,
  files: readonly InboxBodyPicture[],
  keptElsewhere: boolean,
) {
  return Effect.gen(function* () {
    const drawn: DrawnChatPicture[] = [];

    for (const file of files) {
      const picture = yield* drawnChatPictureOf(file, keptElsewhere);

      if (picture !== undefined) drawn.push(picture);
    }

    if (drawn.length === 0) return Option.some([]);
    const alts = altsOf(text);
    const befores = drawn.flatMap((each) => (each.pair === undefined ? [] : [each.pair.before]));

    const kept = yield* keepConversationPictures(target, [
      ...drawn.map((each) => each.picture),
      ...befores,
    ]);

    return Option.map(kept, (pictures) => {
      const keptBefores = pictures.slice(drawn.length);
      let beforeAt = 0;

      return pictures.slice(0, drawn.length).map((each, index): ChatPicture => {
        const one = drawn[index];
        const path = one?.path ?? "";
        const caption = alts.get(path) ?? "";
        const before = one?.pair === undefined ? undefined : keptBefores[beforeAt++];
        const marks = one?.picture.marks;

        const comparison =
          before === undefined || one?.pair === undefined
            ? undefined
            : comparisonOf(before, one.pair.labels, one.pair.before.marks);

        const picture = chatAttachmentOf(
          {
            ...each,
            ...(marks === undefined ? undefined : { marks }),
            ...(comparison === undefined ? undefined : { comparison }),
          },
          caption === "" ? undefined : caption,
        );

        return { path, attachment: picture };
      });
    });
  });
}

function comparisonOf(
  before: KeptPicture,
  labels: Omit<KeptRecordingPair, "before">,
  beforeMarks: readonly RecordingMark[] | undefined,
): RecordingComparisonWire {
  return {
    beforeId: before.id,
    ...(labels.beforeLabel === undefined ? undefined : { beforeLabel: labels.beforeLabel }),
    ...(labels.afterLabel === undefined ? undefined : { afterLabel: labels.afterLabel }),
    ...(beforeMarks === undefined ? undefined : { beforeMarks }),
  };
}

const SLACK_PICTURE_NAME = "picture";

const SLACK_EXTENSION: ReadonlyMap<string, string> = new Map(Object.entries(MEDIA_EXTENSION));

const SLACK_MP4 = MEDIA_EXTENSION[CONVERSATION_MEDIA_TYPE.MP4];

interface SlackStored {
  readonly blobKey: string;
  readonly byteCount: number;
}

interface SlackPicture {
  readonly extension: string;
  readonly title?: string;
  readonly body: { readonly bytes: Uint8Array } | { readonly stored: SlackStored };
  readonly before?: string | undefined;
}

interface KeptSlackVideo {
  readonly stored: SlackStored;
  readonly before?: string | undefined;
}

function keptSlackVideo(
  manager: Agent,
  sandbox: InboxSandboxDoor,
  path: string,
): Effect.Effect<KeptSlackVideo | undefined, never, DatabaseServices> {
  if (!isLowercaseUuid(path)) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const media = yield* readSharedKeptMedia(manager, path);

    if (Option.isNone(media) || !isVideoType(media.value.picture.contentType)) return undefined;
    const { picture, comparison } = media.value;
    const beforeId = comparison?.beforeId;

    const before =
      beforeId === undefined
        ? undefined
        : Option.getOrUndefined(yield* readSharedKeptMedia(manager, beforeId));

    const burned = yield* burnedKeptRecording(sandbox, media.value, before, {});

    if (burned !== undefined) {
      const paired = before !== undefined && isVideoType(before.picture.contentType);

      return { stored: burned, before: paired ? before.id : undefined };
    }

    const { contentType, blobKey, byteCount } = postableMedia(picture.contentType, picture.stored);

    return contentType === picture.contentType ? undefined : { stored: { blobKey, byteCount } };
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

function slackPictureOf(
  manager: Agent,
  sandbox: InboxSandboxDoor,
  { path, attachment }: ChatPicture,
): Effect.Effect<SlackPicture | undefined, StoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const extension = SLACK_EXTENSION.get(attachment.mediaType);

    if (!("id" in attachment) || extension === undefined) return undefined;
    const title = attachment.caption ?? attachment.name;
    const titled = title === undefined || title === "" ? undefined : { title };

    if (isLowercaseUuid(path) && (yield* keptFromSlack(manager, path))) return undefined;
    const video = yield* keptSlackVideo(manager, sandbox, path);

    if (video !== undefined) {
      return {
        extension: SLACK_MP4,
        ...titled,
        body: { stored: video.stored },
        before: video.before,
      };
    }

    const stored = yield* readConversationPicture(manager.conversationId, attachment.id);

    if (Option.isNone(stored)) return undefined;
    const bytes = yield* attachmentBytes(stored.value.body);

    if (Option.isNone(bytes) || bytes.value.byteLength > SANDBOX_DOOR_MAX_BYTES) return undefined;

    return { extension, ...titled, body: { bytes: bytes.value } };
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

function slackPicturesOf(
  manager: Agent,
  sandbox: InboxSandboxDoor,
  pictures: readonly ChatPicture[],
): Effect.Effect<readonly SlackUpload[], never, DatabaseServices> {
  return Effect.gen(function* () {
    const drawn = yield* Effect.forEach(pictures, (picture) =>
      slackPictureOf(manager, sandbox, picture).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
        Effect.map((slack) => ({ path: picture.path, slack })),
      ),
    );

    const paired = new Set(drawn.flatMap(({ slack }) => slack?.before ?? []));

    return drawn
      .flatMap(({ path, slack }) =>
        slack === undefined || (slack.before === undefined && paired.has(path)) ? [] : [slack],
      )
      .map(
        ({ extension, title, body }, index): SlackUpload => ({
          name: `${SLACK_PICTURE_NAME}-${index + 1}.${extension}`,
          ...(title === undefined ? undefined : { title }),
          ...body,
        }),
      );
  });
}

export function posterOf(manager: Agent): ThreadPoster {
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

export function runSendToUser(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices | SlackBot> {
  const read = readSend(input);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(read.failure));

  return sentToUser(call, read.success, input, sandbox);
}

export type ChatSend = Omit<typeof SEND_TO_USER_INPUT.Type, "ask" | "thread"> & {
  readonly thread?: string | undefined;
  readonly ask?: InboxAskPosted | undefined;
};

const callThreadOf = (manager: Agent, poster: ThreadPoster, asking: boolean) =>
  Effect.gen(function* () {
    const root = yield* readRunningTurnCallThread(yield* memberDb(manager.userId), manager.id);

    if (Option.isNone(root)) return undefined;

    if (asking && (yield* openAskStanding(poster, root.value, undefined)) !== undefined) {
      return undefined;
    }

    return root.value;
  });

export function sentToUser(
  call: AgentCall,
  send: ChatSend,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices | SlackBot> {
  const manager = callerAgent(call.caller);

  if (manager?.kind !== AGENT_KIND.MANAGER) {
    return Effect.succeed(agentToolRejected(SEND_TO_USER_REFUSAL.NOT_MANAGER));
  }

  const target = { userId: manager.userId, conversationId: manager.conversationId };
  const { ask, intent, to, title, replaces, fromMessage } = send;
  const threadTs = send.thread === NEW_THREAD ? undefined : send.thread;

  const poster = posterOf(manager);

  return Effect.gen(function* () {
    const placed =
      send.thread === undefined
        ? yield* callThreadOf(manager, poster, ask !== undefined)
        : threadTs;

    const said = {
      clientKey: call.clientKey,
      ...(placed === undefined ? undefined : { inReplyTo: placed }),
      intent,
    };

    const forwards = yield* readForwards(manager, send.forward ?? []);

    if (Result.isFailure(forwards)) return agentToolRejected(forwards.failure);
    const own = yield* managerWordsNamed(manager, send.text);
    const text = yield* withForwards(manager, own, forwards.success);
    const handed = yield* readNativeTurnHanded(target);

    if (handed.spoken === true && ask === undefined) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.SPOKEN);
    }

    const sentBefore = yield* readManagerChatMessageByKey(
      yield* memberDb(manager.userId),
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

    const noticed =
      to !== undefined && NOTICED_INTENTS.has(intent) && Option.isNone(sentBefore)
        ? yield* placeChatNotice(poster, to)
        : undefined;

    if (noticed !== undefined && Result.isFailure(noticed)) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.ADDRESSEE_REFUSED(noticed.failure));
    }

    const resolved =
      ask === undefined || askedBefore ? undefined : yield* causeOfCall(manager, fromMessage);

    if (ask?.type !== INBOX_ASK.SETUP && resolved !== undefined && Result.isFailure(resolved)) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.ASK_REFUSED(resolved.failure));
    }

    const post =
      ask === undefined
        ? undefined
        : {
            title: title ?? titleOf(own),
            body: text,
            ask,
            cause: resolved === undefined ? undefined : Result.getOrUndefined(resolved),
            ...(to === undefined ? undefined : { to }),
          };

    const place = post === undefined ? undefined : yield* placeChatAsk(poster, input, post);

    if (place !== undefined && Result.isFailure(place)) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.ASK_REFUSED(place.failure));
    }

    const named =
      Option.isSome(sentBefore) && ask === undefined
        ? Result.succeed({ body: text, files: [] })
        : yield* bodyFiles(poster, text, sandbox, CHAT_EMBEDS);

    if (Result.isFailure(named)) return agentToolRejected(named.failure);

    const asked =
      post === undefined || place === undefined
        ? undefined
        : yield* readiedPost(poster, post, place.success, named.success, sandbox);

    if (asked !== undefined && Result.isFailure(asked)) {
      return agentToolRejected(SEND_TO_USER_REFUSAL.ASK_REFUSED(asked.failure));
    }

    const { files } = named.success;

    const chatPictures =
      files.length === 0 || Option.isSome(sentBefore)
        ? Option.some([])
        : yield* chatAttachmentsOf(target, text, files, asked !== undefined);

    if (Option.isNone(chatPictures)) return agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT);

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
      return agentToolRejected(SEND_TO_USER_REFUSAL.NO_THREAD(placed ?? ""));
    }

    if (written.kind !== MANAGER_SAID.KEPT) return agentToolRejected(SEND_TO_USER_REFUSAL.UNKEPT);

    yield* keepForwardedCopies(agentViewer(manager), manager, written.id, forwards.success);

    if (!written.repeated) {
      yield* keepLinkedCopies(manager, written.id, words, forwards.success);
    }

    if (noticed !== undefined && !written.repeated) {
      yield* afterResponse(
        "a Manager's message notice",
        noticeManagerSaid(manager, {
          messageId: written.id,
          to: noticed.success.addresseeId,
          text: words,
          needsYou: intent === MANAGER_CHAT_INTENT.ALERT,
        }),
      );
    }

    const answer: WireRecord = {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      message_id: written.id,
      thread: written.threadRoot,
    };

    const posted =
      asked === undefined ? undefined : yield* postChatAsk(poster, written.id, asked.success);

    const inSlack =
      written.threadRoot !== null &&
      !written.repeated &&
      (yield* postChatReplyToSlack(manager, written.threadRoot, words, {
        manager: true,
        messageId: written.id,
        pictures: slackPicturesOf(manager, sandbox, sharedInSlack(text, pictures)),
      }));

    const mirrored: WireRecord = inSlack ? { ...answer, slack: SLACK_MIRRORED } : answer;

    if (posted === undefined) return mirrored;

    const withAsk: WireRecord =
      posted.status === ACTION_RESULT_STATUS.ACCEPTED
        ? {
            ...mirrored,
            ask: { id: posted.thread.id, key: posted.thread.key, status: posted.thread.status },
            ...(posted.note === undefined ? undefined : { note: posted.note }),
          }
        : { ...mirrored, ask_refused: posted.reason };

    return withAsk;
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.catch((failure) =>
      Effect.succeed(
        agentToolRejected(
          isBlobStoreUnconfigured(failure)
            ? SEND_TO_USER_REFUSAL.UNCONFIGURED
            : SEND_TO_USER_REFUSAL.UNKEPT,
        ),
      ),
    ),
  );
}
