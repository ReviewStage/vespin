import { posix } from "node:path";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { postableMedia, type StoredAttachment } from "@repo/database/models/attachment-body";
import {
  keepConversationPictures,
  type PictureToKeep,
  readConversationPictureMarks,
} from "@repo/database/models/conversation-pictures";
import { managerChatIdsOf } from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  markSlackUnsent,
  recordSlackAgentThread,
  recordSlackChatMessage,
  type SlackThread,
} from "@repo/database/models/slack-installation-store";
import { SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  type ConversationMediaType,
  isVideoType,
  type KeptPicture,
} from "@repo/features/conversation-picture-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { type ManagerChatAttachment, SLACK_UNSENT } from "@repo/features/manager-chat-live";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type RecordingMark, recordingComparisonLabelSchema } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { isLowercaseUuid, isRecord, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Clock, Effect, Option, Predicate, Result, Schema } from "effect";
import {
  type AgentCall,
  agentToolRejected,
  callerAgent,
  NEW_THREAD,
  orStoreRefusal,
} from "../agents/agent-tools.js";
import { agentViewer, sharedAbroad } from "../agents/answer-reach.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { MANAGER_SAID, writeManagerSaid } from "../agents/coder-host/manager-chat-row.js";
import { chatAttachmentOf, storeSandboxMediaFile } from "../agents/coder-host/show-media.js";
import { recordingPlaceOf, slackMp4Filename } from "../agents/recording-burn.js";
import { workspaceStepOf } from "../agents/written-mentions.js";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import { withSharedPageLinks } from "../pages/page-share-links.js";
import { copyAttachment, withAttachmentUploads } from "../storage/attachment-uploads.js";
import {
  type BurnedVideo,
  burnedKeptMedia,
  burnedKeptRecording,
  type KeptMedia,
  keptMediaName,
  readSharedKeptMedia,
  storeBurnedComparisonSlackVideo,
  storeBurnedSlackVideo,
} from "./kept-recording-burn.js";
import {
  type SlackBot,
  type SlackMessage,
  type SlackSendFailure,
  type SlackUpload,
  slackFailureWords,
} from "./slack-bot.js";
import {
  SLACK_MARKDOWN_CHARS,
  slackClipped,
  slackMarkdownBlock,
  slackOpenInBlock,
} from "./slack-markdown.js";
import { slackPageFilesOf } from "./slack-page-files.js";
import {
  reachChannel,
  reachSlack,
  SLACK_REACH_REFUSAL,
  SLACK_USE,
  type SlackReach,
} from "./slack-reach.js";
import { namedMember, withSlackMentions } from "./slack-written-mentions.js";

const SLACK_MESSAGE_CHARS = 4_000;

const NOTIFICATION_CHARS = 2_500;

const SLACK_MESSAGE_FILES = 10;

const SLACK_MESSAGE_REFUSAL = {
  UNREADABLE: `Not sent: pass text, one short message of at most ${SLACK_MESSAGE_CHARS} characters, at most one of channel and member, and at most ${SLACK_MESSAGE_FILES} files.`,
  NO_THREAD:
    "Not sent: no Slack thread speaks for you, so name a channel or a member, with thread, or answer in your final message as you would anywhere else.",
  MANAGER_WITHOUT_PLACE: `Not sent: a Manager names where each message goes: pass channel, or member for a DM, with thread, the ts of a message to reply under or "${NEW_THREAD}" to post at the top level of that channel or DM.`,
  PLACE_WITHOUT_THREAD: `Not sent: thread is required with channel or member: pass the ts of a message to reply under, or "${NEW_THREAD}" to post at the top level of that channel or DM.`,
  NEW_WITHOUT_PLACE: `Not sent: thread "${NEW_THREAD}" needs a channel or a member to post in: name one, or leave thread out to reply in your own Slack thread.`,
  NOT_MEMBER: "Not sent: that member is no member of your workspace.",
  NOT_POSTED: "Not sent: Slack did not take the message; send it again.",
  NO_APP:
    "Not sent: you speak in Slack only through your own Slack app, and it is not connected. Your message stands in your chat instead, with a Connect button under it, so do not send it again.",
  NOT_AGENT: "Not sent: only a coding agent sends a Slack message.",
  CHIEF_OF_STAFF: `Not sent: a Chief of Staff is private to its owner, so other members cannot open it or reply to it. Pass your owner as member to DM them; answer a Slack thread mirrored in your chat with ${AGENT_TOOL.SEND_TO_USER}.`,
  PRIVATE_MANAGER:
    "Not sent: a Manager with limited access and the agents on its tasks send nothing in Slack.",
} as const;

const SLACK_FILE_REFUSAL = {
  NO_FILE: "Not sent: no such file in your sandbox:",
  NOT_IMAGE:
    "Not sent: that file is not a PNG, JPEG, or WebP image, a WebM or MP4 video, or a WAV, MP3, M4A, AAC, or Ogg sound clip:",
  NOT_VIDEO_PAIR: "Not sent: comparisons pair only WebM or MP4 recordings:",
  TOO_LARGE: `Not sent: a picture is shared up to ${INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000} MB, and a video or a sound clip up to ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB; make it smaller and send it again:`,
  UNREADABLE: "Not sent: that file could not be read from your sandbox:",
  NOT_KEPT: `Not sent: no picture, recording, or sound clip an agent of your workspace showed with ${AGENT_TOOL.SHOW_MEDIA}, on a task you can reach, has that id:`,
  MIXED_PAIR: `Not sent: a comparison pairs two sandbox paths or two ${AGENT_TOOL.SHOW_MEDIA} ids, not one of each:`,
} as const;

const SLACK_MANNERS =
  "Talk in Slack like a coworker, not a report: casual, plain words, the answer first. Most " +
  "replies are one or two short messages of a sentence or two each, one call per message, and " +
  "rarely more than three. Leave out how you found it, file paths, numbers, and caveats unless " +
  "they change the answer, and offer more if they want it. No headings, bold labels, or long " +
  "lists. Speak only when you add something its readers don't already have; staying quiet is " +
  'often the right call. Send no "on it" or progress messages, and don\'t nudge a thread that ' +
  "has gone quiet. Where people are talking to each other, stay out unless a message is aimed " +
  "at you.";

const SEND_SLACK_MESSAGE_INPUT = Schema.Struct({
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(SLACK_MESSAGE_CHARS)),
    "One message, in Markdown, as a person would send it in Slack: a sentence or two. A " +
      "workspace member's mention link becomes a real Slack mention.",
  ),
  channel: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty()),
      `A channel the bot is in, by the id or name ${AGENT_TOOL.LIST_SLACK_CHANNELS} answered; ` +
        "a coding agent leaves it and member out for its own Slack thread, and a Manager always " +
        "names one of them.",
    ),
  ),
  member: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty()),
      "A member of your workspace to DM, by their mention link or user id.",
    ),
  ),
  thread: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty()),
      `Required with channel or member: the \`ts\` of a message to reply under, or "${NEW_THREAD}" to post at the top level of that channel or DM. ` +
        "With neither, a coding agent leaves it out to reply in its own Slack thread, or passes the `ts` of another message in its channel.",
    ),
  ),
  files: Schema.optionalKey(
    describeWire(
      Schema.Array(Schema.Trim.check(Schema.isNonEmpty())).check(
        Schema.isMaxLength(SLACK_MESSAGE_FILES),
      ),
      "Pictures, recordings, or sound clips, each a path in your sandbox or the id " +
        `${AGENT_TOOL.SHOW_MEDIA} answered for one an agent of your workspace showed, shared as ` +
        `files under the message: a PNG, JPEG, or WebP of at most ${INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000} MB, or a WebM or ` +
        `MP4 video or a WAV, MP3, M4A, AAC, or Ogg sound clip of at most ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB. ` +
        `They also show in ${PRODUCT_NAME}, in your transcript or your chat.`,
    ),
  ),
  comparisons: Schema.optionalKey(
    describeWire(
      Schema.Array(
        Schema.Struct({
          before: Schema.Trim.check(Schema.isNonEmpty()),
          after: Schema.Trim.check(Schema.isNonEmpty()),
          before_label: Schema.optionalKey(recordingComparisonLabelSchema),
          after_label: Schema.optionalKey(recordingComparisonLabelSchema),
        }),
      ).check(Schema.isMaxLength(SLACK_MESSAGE_FILES)),
      "Before/after recording pairs, each two paths in your sandbox or two " +
        `${AGENT_TOOL.SHOW_MEDIA} ids, each rendered as one side-by-side MP4 with chapter scrubber and full step table underneath.`,
    ),
  ),
});

type SendSlackMessageInput = typeof SEND_SLACK_MESSAGE_INPUT.Type;

const readInput = Schema.decodeUnknownResult(SEND_SLACK_MESSAGE_INPUT);

export const SEND_SLACK_MESSAGE_TOOL = {
  name: AGENT_TOOL.SEND_SLACK_MESSAGE,
  description:
    "Send one message as the Slack bot: in a channel the bot is in, to a workspace member as a " +
    "DM, or, for a coding agent that names no place, in the Slack thread it was started from or " +
    "last written in. A Manager always names a channel or a member. With a channel or a member, " +
    "`thread` says which message to reply under or that yours is a new one. Any `files` you made are shared under it. " +
    "Nothing reaches Slack unless you send it: not your inbox threads, and not what you show " +
    `with ${AGENT_TOOL.SHOW_MEDIA}. DM a member yourself only where a ping is worth it, such ` +
    "as an ask that blocks your work, in your own words. A reply in the thread your message " +
    "stands in reaches you. " +
    `${SLACK_MANNERS} Where the work opened a pull request, your closing message carries your ` +
    `own ${PRODUCT_NAME} link, your agent's page, beside the pull request's, since nothing ` +
    "else posts it. Answers `accepted` with the " +
    "message's `channelId`, `ts`, `threadTs`, and `link`, with `unsent` naming any file Slack " +
    "did not take, or `rejected` and why.",
  inputSchema: SEND_SLACK_MESSAGE_INPUT,
} as const;

const CHIEF_OF_STAFF_SEND_SLACK_MESSAGE_TOOL = {
  name: AGENT_TOOL.SEND_SLACK_MESSAGE,
  description:
    "Send one Slack DM to your own member: name them in `member` and pass `thread` (`ts` of a " +
    `message to reply under, or "${NEW_THREAD}" for a new message). A Chief of Staff can only ` +
    "DM its owner in Slack, never post in a channel or DM anyone else. Any `files` you made are " +
    "shared under it. Nothing reaches Slack unless you send it: not your chat, and not what you " +
    `show with ${AGENT_TOOL.SHOW_MEDIA}. DM your member only where a Slack ping is worth it. A ` +
    `reply in that thread reaches you. ${SLACK_MANNERS} Answers \`accepted\` with the ` +
    "message's `channelId`, `ts`, `threadTs`, and `link`, with `unsent` naming any file Slack " +
    "did not take, or `rejected` and why.",
  inputSchema: SEND_SLACK_MESSAGE_INPUT,
} as const;

export function sendSlackMessageToolOf(chiefOfStaff: boolean) {
  return chiefOfStaff ? CHIEF_OF_STAFF_SEND_SLACK_MESSAGE_TOOL : SEND_SLACK_MESSAGE_TOOL;
}

function sentOrNone<E extends SlackSendFailure | StoreFailure, R>(
  sent: Effect.Effect<Option.Option<SlackMessage>, E, R>,
) {
  return sent.pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning("The Slack bot could not send an agent's message", {
          failure: slackFailureWords(failure),
        }),
        Option.none<SlackMessage>(),
      ),
    ),
  );
}

function openedIn(agent: Agent, clientKey: string) {
  const [messageId] = managerChatIdsOf(clientKey);

  return agent.kind === AGENT_KIND.MANAGER && messageId !== undefined
    ? { kind: LINK_DESTINATION.MESSAGE, agentId: agent.id, messageId }
    : recordingPlaceOf(agent, undefined);
}

function repliedUnder(input: SendSlackMessageInput): string | undefined {
  return input.thread === NEW_THREAD ? undefined : input.thread;
}

const postedMessage = Effect.fn("web/slackAgentPost")(function* (
  reach: SlackReach,
  clientKey: string,
  input: SendSlackMessageInput,
  text: string,
  files: readonly SlackUpload[],
) {
  const { bot, agent } = reach;
  const unsent = new Set<SlackUpload>();

  const opener = yield* workspaceStepOf(agent.userId, agent.organizationId).pipe(
    Effect.map((step) => [slackOpenInBlock(linkOf(openedIn(agent, clientKey), step))]),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => []),
  );

  const said = {
    text: slackClipped(text, NOTIFICATION_CHARS),
    blocks: [slackMarkdownBlock(text), ...opener],
  };

  const content = {
    ...said,
    files,
    withUnsent: (missed: readonly SlackUpload[]) => {
      for (const upload of missed) unsent.add(upload);

      return said;
    },
  };

  let posted: Option.Option<SlackMessage>;

  const under =
    agent.kind === AGENT_KIND.MANAGER && Option.isSome(reach.thread)
      ? reach.thread.value.threadTs
      : repliedUnder(input);

  let threadTs = under;
  let keptFor: string;

  if (input.member !== undefined) {
    const member = yield* namedMember(input.member, agent.organizationId);

    if (Option.isNone(member)) return Result.fail<string>(SLACK_MESSAGE_REFUSAL.NOT_MEMBER);
    keptFor = member.value;

    posted = yield* sentOrNone(bot.dm(member.value, content, under));
  } else {
    keptFor = reach.agent.userId;
    const current = Option.getOrUndefined(reach.thread);
    const named = input.channel ?? current?.channelId;

    if (named === undefined) return Result.fail<string>(SLACK_MESSAGE_REFUSAL.NO_THREAD);
    const channel = yield* reachChannel(reach, named, SLACK_USE.POST);

    if (Result.isFailure(channel)) return Result.fail<string>(channel.failure);

    if (input.channel === undefined) threadTs ??= current?.threadTs;

    posted =
      threadTs === undefined
        ? yield* sentOrNone(bot.post(channel.success.id, content))
        : yield* sentOrNone(bot.reply(channel.success.id, threadTs, content));
  }

  if (Option.isNone(posted)) return Result.fail<string>(SLACK_MESSAGE_REFUSAL.NOT_POSTED);

  return Result.succeed({ message: posted.value, threadTs, keptFor, unsent });
});

interface SharedFile {
  readonly picture: PictureToKeep | undefined;
  readonly upload: SlackUpload;
}

function sharedUpload(
  name: string,
  contentType: ConversationMediaType,
  stored: StoredAttachment,
  burned: BurnedVideo | undefined,
): SlackUpload {
  if (burned !== undefined) return { name: slackMp4Filename(name), stored: burned };
  const posted = postableMedia(contentType, stored);

  return {
    name: posted.contentType === contentType ? name : slackMp4Filename(name),
    stored: { blobKey: posted.blobKey, byteCount: posted.byteCount },
  };
}

const keptSlackFile = Effect.fnUntraced(function* (
  media: KeptMedia,
  burned: BurnedVideo | undefined,
) {
  const { picture } = media;
  const stored = yield* copyAttachment(picture.stored, picture.contentType);
  const own = { ...picture, stored };

  return {
    picture: own,
    upload: sharedUpload(keptMediaName(media), picture.contentType, stored, burned),
  };
});

const keptPairFile = Effect.fnUntraced(function* (
  sandbox: InboxSandboxDoor,
  agent: Agent,
  pair: NonNullable<SendSlackMessageInput["comparisons"]>[number],
) {
  const before = yield* readSharedKeptMedia(agent, pair.before);

  if (Option.isNone(before)) return Result.fail(`${SLACK_FILE_REFUSAL.NOT_KEPT} ${pair.before}`);

  const after = yield* readSharedKeptMedia(agent, pair.after);

  if (Option.isNone(after)) return Result.fail(`${SLACK_FILE_REFUSAL.NOT_KEPT} ${pair.after}`);

  for (const [id, media] of [
    [pair.before, before.value],
    [pair.after, after.value],
  ] as const) {
    if (!isVideoType(media.picture.contentType)) {
      return Result.fail(`${SLACK_FILE_REFUSAL.NOT_VIDEO_PAIR} ${id}`);
    }
  }

  const burned = yield* burnedKeptRecording(sandbox, after.value, before.value, {
    beforeLabel: pair.before_label,
    afterLabel: pair.after_label,
  });

  return Result.succeed<SharedFile>(yield* keptSlackFile(after.value, burned));
});

const recordingMarks = (agent: Agent, sha256: string) =>
  readConversationPictureMarks(agent.conversationId, sha256).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed((): readonly RecordingMark[] => []),
  );

const storedFiles = Effect.fn("web/slackAgentFiles")(function* (
  sandbox: InboxSandboxDoor,
  agent: Agent,
  paths: readonly string[],
  comparisons: NonNullable<SendSlackMessageInput["comparisons"]> = [],
) {
  const files: SharedFile[] = [];

  for (const path of paths) {
    if (isLowercaseUuid(path)) {
      const media = yield* readSharedKeptMedia(agent, path);

      if (Option.isNone(media))
        return Result.fail<string>(`${SLACK_FILE_REFUSAL.NOT_KEPT} ${path}`);
      const burned = yield* burnedKeptMedia(sandbox, agent, media.value);
      files.push(yield* keptSlackFile(media.value, burned));
      continue;
    }

    const stored = yield* storeSandboxMediaFile(sandbox, path, SLACK_FILE_REFUSAL);

    if (Result.isFailure(stored)) return Result.fail<string>(stored.failure);
    const { stored: saved, picture } = stored.success;
    const baseName = posix.basename(path);

    if (picture === undefined || !isVideoType(picture.contentType)) {
      files.push({
        picture,
        upload: { name: baseName, stored: { blobKey: saved.blobKey, byteCount: saved.byteCount } },
      });
      continue;
    }

    const marks = yield* recordingMarks(agent, picture.sha256);

    const burned =
      marks.length === 0 ? undefined : yield* storeBurnedSlackVideo(sandbox, path, marks);

    files.push({ picture, upload: sharedUpload(baseName, picture.contentType, saved, burned) });
  }

  for (const pair of comparisons) {
    const keptPair = isLowercaseUuid(pair.after);

    if (isLowercaseUuid(pair.before) !== keptPair) {
      return Result.fail<string>(`${SLACK_FILE_REFUSAL.MIXED_PAIR} ${pair.before}`);
    }

    if (keptPair) {
      const pairFiles = yield* keptPairFile(sandbox, agent, pair);

      if (Result.isFailure(pairFiles)) return Result.fail<string>(pairFiles.failure);
      files.push(pairFiles.success);
      continue;
    }

    const beforeStored = yield* storeSandboxMediaFile(sandbox, pair.before, SLACK_FILE_REFUSAL);

    if (Result.isFailure(beforeStored)) return Result.fail<string>(beforeStored.failure);
    const afterStored = yield* storeSandboxMediaFile(sandbox, pair.after, SLACK_FILE_REFUSAL);

    if (Result.isFailure(afterStored)) return Result.fail<string>(afterStored.failure);

    const { picture: beforePicture } = beforeStored.success;
    const { stored: afterSaved, picture: afterPicture } = afterStored.success;

    if (beforePicture === undefined || !isVideoType(beforePicture.contentType)) {
      return Result.fail<string>(`${SLACK_FILE_REFUSAL.NOT_VIDEO_PAIR} ${pair.before}`);
    }

    if (afterPicture === undefined || !isVideoType(afterPicture.contentType)) {
      return Result.fail<string>(`${SLACK_FILE_REFUSAL.NOT_VIDEO_PAIR} ${pair.after}`);
    }

    const beforeMarks = yield* recordingMarks(agent, beforePicture.sha256);
    const afterMarks = yield* recordingMarks(agent, afterPicture.sha256);

    const burned = yield* storeBurnedComparisonSlackVideo(sandbox, {
      beforePath: pair.before,
      afterPath: pair.after,
      beforeMarks,
      afterMarks,
      beforeLabel: pair.before_label,
      afterLabel: pair.after_label,
    });

    files.push({
      picture: afterPicture,
      upload: sharedUpload(
        posix.basename(pair.after),
        afterPicture.contentType,
        afterSaved,
        burned,
      ),
    });
  }

  return Result.succeed<readonly SharedFile[]>(files);
});

const keptFiles = (
  agent: Agent,
  files: readonly SharedFile[],
): Effect.Effect<readonly KeptPicture[], never, DatabaseServices> =>
  Effect.gen(function* () {
    const pictures = files.flatMap((file) => (file.picture === undefined ? [] : [file.picture]));

    if (pictures.length === 0) return [];
    const target = { userId: agent.userId, conversationId: agent.conversationId };
    const kept = yield* keepConversationPictures(target, pictures);

    if (Option.isSome(kept)) return kept.value;
    yield* Effect.logWarning("A Slack message's files were not kept: the transcript is full.");

    return [];
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => []),
  );

const chatOfSlackPost = (
  manager: Agent,
  posted: SlackMessage,
  thread: SlackThread,
  clientKey: string,
  said: { readonly text: string; readonly attachments: readonly ManagerChatAttachment[] },
): Effect.Effect<void, never, DatabaseServices> =>
  Effect.gen(function* () {
    const [id = clientKey] = managerChatIdsOf(clientKey);

    const root = yield* claimSlackThreadChatRoot({
      ...thread,
      agentId: manager.id,
      root: id,
    });

    const written = yield* writeManagerSaid(manager, {
      clientKey,
      ...said,
      inReplyTo: Option.getOrUndefined(Option.filter(root, (standing) => standing !== id)),
    });

    if (written.kind !== MANAGER_SAID.KEPT) {
      return yield* Effect.logWarning(
        `a Manager's Slack message was not kept in its chat: ${written.kind}`,
      );
    }

    yield* recordSlackChatMessage({
      agentId: manager.id,
      chatId: written.id,
      organizationId: thread.organizationId,
      channelId: posted.channel,
      ts: posted.ts,
      direct: true,
    });
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

const unsentInChat = Effect.fn("web/slackAgentUnsent")(function* (
  manager: Agent,
  clientKey: string,
  input: SendSlackMessageInput,
  sandbox: InboxSandboxDoor,
) {
  const files = yield* storedFiles(sandbox, manager, input.files ?? [], input.comparisons ?? []);

  if (Result.isFailure(files)) return agentToolRejected(files.failure);
  const pictures = yield* keptFiles(manager, files.success);

  const written = yield* writeManagerSaid(manager, {
    clientKey,
    text: input.text,
    attachments: pictures.map((each) => chatAttachmentOf(each, undefined)),
  });

  if (written.kind !== MANAGER_SAID.KEPT) {
    return agentToolRejected(SLACK_REACH_REFUSAL.MANAGER_NOT_CONNECTED);
  }

  yield* markSlackUnsent({
    agentId: manager.id,
    chatId: written.id,
    slackUnsent: SLACK_UNSENT.MANAGER,
  });

  return agentToolRejected(SLACK_MESSAGE_REFUSAL.NO_APP);
});

function readSend(
  input: UnparsedWireValue,
  manager: boolean,
): Result.Result<SendSlackMessageInput, string> {
  if (isRecord(input)) {
    const { channel, member, thread } = input;
    const placed = channel !== undefined || member !== undefined;
    const said = Predicate.isString(thread) ? thread.trim() : "";

    if (placed && said === "") return Result.fail(SLACK_MESSAGE_REFUSAL.PLACE_WITHOUT_THREAD);

    if (!placed && manager) return Result.fail(SLACK_MESSAGE_REFUSAL.MANAGER_WITHOUT_PLACE);

    if (!placed && said === NEW_THREAD) {
      return Result.fail(SLACK_MESSAGE_REFUSAL.NEW_WITHOUT_PLACE);
    }
  }

  const read = readInput(input);

  if (
    Result.isFailure(read) ||
    (read.success.channel !== undefined && read.success.member !== undefined) ||
    (read.success.files?.length ?? 0) + (read.success.comparisons?.length ?? 0) >
      SLACK_MESSAGE_FILES
  ) {
    return Result.fail(SLACK_MESSAGE_REFUSAL.UNREADABLE);
  }

  return Result.succeed(read.success);
}

const privacyRefusal = Effect.fn("web/slackPrivacyRefusal")(function* (
  agent: Agent,
  input: SendSlackMessageInput,
) {
  if (agent.privateManagerId !== null) return SLACK_MESSAGE_REFUSAL.PRIVATE_MANAGER;

  if (!isChiefOfStaff(agent)) return undefined;

  if (input.member === undefined) return SLACK_MESSAGE_REFUSAL.CHIEF_OF_STAFF;
  const member = yield* namedMember(input.member, agent.organizationId);

  if (Option.isNone(member)) return SLACK_MESSAGE_REFUSAL.NOT_MEMBER;

  return member.value === agent.userId ? undefined : SLACK_MESSAGE_REFUSAL.CHIEF_OF_STAFF;
});

export function runSendSlackMessage(
  call: Pick<AgentCall, "caller" | "clientKey">,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, SlackBot | DatabaseServices> {
  const agent = callerAgent(call.caller);

  if (agent === undefined)
    return Effect.succeed(agentToolRejected(SLACK_MESSAGE_REFUSAL.NOT_AGENT));

  const read = readSend(input, agent.kind === AGENT_KIND.MANAGER);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(read.failure));

  return orStoreRefusal(
    Effect.gen(function* () {
      const refused = yield* privacyRefusal(agent, read.success);

      if (refused !== undefined) return agentToolRejected(refused);

      const reached = yield* reachSlack(agent, SLACK_USE.POST, {
        channel: read.success.channel,
        ts: repliedUnder(read.success),
      });

      if (Result.isFailure(reached)) {
        return reached.failure === SLACK_REACH_REFUSAL.MANAGER_NOT_CONNECTED
          ? yield* unsentInChat(agent, call.clientKey, read.success, sandbox)
          : agentToolRejected(reached.failure);
      }

      const reach = reached.success;

      const files = yield* storedFiles(
        sandbox,
        agent,
        read.success.files ?? [],
        read.success.comparisons ?? [],
      );

      if (Result.isFailure(files)) return agentToolRejected(files.failure);
      const written = read.success.text;
      const sharer = { manager: agent, organizationId: agent.organizationId };
      const sharedAt = yield* Clock.currentTimeMillis;
      const withLinks = yield* withSharedPageLinks({ ...sharer, sharedAt }, written);
      const linked = withLinks.length > SLACK_MARKDOWN_CHARS ? written : withLinks;
      const text = yield* withSlackMentions(reach.bot, agent.organizationId, linked);

      const pages = yield* slackPageFilesOf(
        agent.userId,
        agent.organizationId,
        written,
        sharedAbroad(agentViewer(agent)),
      );

      const uploads = [...files.success.map((file) => file.upload), ...pages];
      const posted = yield* postedMessage(reach, call.clientKey, read.success, text, uploads);

      if (Result.isFailure(posted)) return agentToolRejected(posted.failure);
      const { message, threadTs, keptFor, unsent } = posted.success;
      const thread = threadTs ?? message.ts;
      yield* recordSlackAgentThread({
        organizationId: agent.organizationId,
        channelId: message.channel,
        threadTs: thread,
        agentId: agent.id,
        userId: keptFor,
        origin: SLACK_THREAD_ORIGIN.AGENT_POST,
      });
      const shared = files.success.filter((file) => !unsent.has(file.upload));
      const pictures = yield* keptFiles(agent, shared);
      const attachments = pictures.map((each) => chatAttachmentOf(each, undefined));

      if (agent.kind === AGENT_KIND.MANAGER) {
        const where = {
          organizationId: agent.organizationId,
          channelId: message.channel,
          threadTs: thread,
        };

        const said = { text: read.success.text, attachments };
        yield* chatOfSlackPost(agent, message, where, call.clientKey, said);
      }

      const link = yield* reach.bot.permalink(message.channel, message.ts);

      const answer: WireRecord = {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        channelId: message.channel,
        ts: message.ts,
        ...(threadTs === undefined ? undefined : { threadTs }),
        ...(Option.isSome(link) ? { link: link.value } : undefined),
        ...(pictures.length === 0
          ? undefined
          : { pictures: pictures.map((each) => ({ ...each })) }),
        ...(unsent.size === 0 ? undefined : { unsent: [...unsent].map((upload) => upload.name) }),
      };

      return answer;
    }).pipe(withAttachmentUploads),
  );
}
