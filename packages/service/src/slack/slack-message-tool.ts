import { posix } from "node:path";
import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type PictureToKeep,
  readConversationPictureMarks,
} from "@repo/database/models/conversation-pictures";
import { managerChatIdsOf } from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  recordSlackAgentThread,
  recordSlackChatMessage,
  type SlackThread,
  slackNotificationsOn,
} from "@repo/database/models/slack-installation-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  CONVERSATION_MEDIA_TYPE,
  isVideoType,
  type KeptPicture,
} from "@repo/features/conversation-picture-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import {
  decodeMention,
  MENTION_KIND,
  type Mention,
  memberMentionOf,
  mentionLinksIn,
  mentionName,
} from "@repo/features/mention-link";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type RecordingMark, recordingComparisonLabelSchema } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES, MP4_TYPE } from "@repo/features/video-signature";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Clock, Effect, Option, Result, Schema } from "effect";
import {
  type AgentCall,
  agentToolRejected,
  callerAgent,
  orStoreRefusal,
} from "../agents/agent-tools.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { MANAGER_SAID, writeManagerSaid } from "../agents/coder-host/manager-chat-row.js";
import { chatAttachmentOf, storeSandboxMediaFile } from "../agents/coder-host/show-media.js";
import { slackMp4Filename } from "../agents/recording-burn.js";
import { workspaceStepOf } from "../agents/written-mentions.js";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import { withSharedPageLinks } from "../pages/page-share-links.js";
import { keepStoredPictures } from "../storage/attachment-keeps.js";
import {
  type AttachmentUploads,
  reserveAttachmentUpload,
  SANDBOX_UPLOAD_SECONDS,
  withAttachmentUploads,
} from "../storage/attachment-uploads.js";
import { BlobStore } from "../storage/blob-store.js";
import type { SlackBot, SlackMessage, SlackUpload, SlackWorkspaceBot } from "./slack-bot.js";
import {
  SLACK_MARKDOWN_CHARS,
  slackClipped,
  slackMarkdownBlock,
  slackOpenInBlock,
} from "./slack-markdown.js";
import { slackPageFilesOf } from "./slack-page-files.js";
import { reachChannel, reachSlack, SLACK_USE, type SlackReach } from "./slack-reach.js";

const SLACK_MESSAGE_CHARS = 4_000;

const NOTIFICATION_CHARS = 2_500;

const SLACK_MESSAGE_FILES = 10;

const SLACK_MESSAGE_REFUSAL = {
  UNREADABLE: `Not sent: pass text, one short message of at most ${SLACK_MESSAGE_CHARS} characters, at most one of channel and member, and at most ${SLACK_MESSAGE_FILES} files.`,
  NOTIFICATIONS_OFF:
    "Not sent: that member turned their Slack notifications off, so don't DM them; your inbox threads still reach them.",
  NO_THREAD:
    "Not sent: no Slack thread speaks for you, so name a channel or a member, or answer in your final message as you would anywhere else.",
  NOT_MEMBER: "Not sent: that member is no member of your workspace.",
  NOT_POSTED: "Not sent: Slack did not take the message; send it again.",
  NOT_AGENT: "Not sent: only a coding agent sends a Slack message.",
} as const;

const SLACK_FILE_REFUSAL = {
  NO_FILE: "Not sent: no such file in your sandbox:",
  NOT_IMAGE:
    "Not sent: that file is not a PNG, JPEG, or WebP image, a WebM or MP4 video, or a WAV, MP3, M4A, AAC, or Ogg sound clip:",
  NOT_VIDEO_PAIR: "Not sent: comparisons pair only WebM or MP4 recordings:",
  TOO_LARGE: `Not sent: a picture is shared up to ${INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000} MB, and a video or a sound clip up to ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB; make it smaller and send it again:`,
  UNREADABLE: "Not sent: that file could not be read from your sandbox:",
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
        "leave it and member out for your own Slack thread.",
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
      "The `ts` of a message to reply under, in the channel, the DM, or your own thread's channel.",
    ),
  ),
  files: Schema.optionalKey(
    describeWire(
      Schema.Array(Schema.Trim.check(Schema.isNonEmpty())).check(
        Schema.isMaxLength(SLACK_MESSAGE_FILES),
      ),
      "Pictures, recordings, or sound clips you made, each a path in your sandbox, shared as " +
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
      "Before/after recording pairs in your sandbox, each rendered as one side-by-side MP4 with chapter scrubber and full step table underneath.",
    ),
  ),
});

type SendSlackMessageInput = typeof SEND_SLACK_MESSAGE_INPUT.Type;

const readInput = Schema.decodeUnknownResult(SEND_SLACK_MESSAGE_INPUT);

export const SEND_SLACK_MESSAGE_TOOL = {
  name: AGENT_TOOL.SEND_SLACK_MESSAGE,
  description:
    "Send one message as the Slack bot: in the Slack thread you were started from or last " +
    "written in where you name no place, in a channel the bot is in, or to a workspace member " +
    "as a DM, at the top level or under `thread`, with any `files` you made shared under it. " +
    "Nothing reaches Slack unless you send it: not your inbox threads, and not what you show " +
    `with ${AGENT_TOOL.SHOW_MEDIA}. DM a member yourself only where a ping is worth it, such ` +
    "as an ask that blocks your work, in your own words; a member who turned Slack " +
    "notifications off is not DMed. A reply in the thread your message stands in reaches you. " +
    `${SLACK_MANNERS} Where the work opened a pull request, your closing message carries your ` +
    `own ${PRODUCT_NAME} link, your agent's page, beside the pull request's, since nothing ` +
    "else posts it. Answers `accepted` with the " +
    "message's `channelId`, `ts`, `threadTs`, and `link`, with `unsent` naming any file Slack " +
    "did not take, or `rejected` and why.",
  inputSchema: SEND_SLACK_MESSAGE_INPUT,
} as const;

function namedMember(named: string): string {
  const mention = memberMentionOf(named);

  return mention?.kind === MENTION_KIND.PERSON ? mention.userId : named;
}

const writtenInSlack = Effect.fnUntraced(function* (
  bot: Pick<SlackWorkspaceBot, "memberSlackId">,
  organizationId: string,
  found: Map<string, Option.Option<string>>,
  mention: Mention | undefined,
  label: string,
) {
  if (mention?.kind === MENTION_KIND.SLACK_USER) return `<@${mention.slackUserId}>`;

  if (mention?.kind !== MENTION_KIND.PERSON) return undefined;
  let slackId = found.get(mention.userId);

  if (slackId === undefined) {
    const member = yield* isWorkspaceMember(mention.userId, organizationId);
    slackId = member ? yield* bot.memberSlackId(mention.userId) : Option.none<string>();
    found.set(mention.userId, slackId);
  }

  return Option.match(slackId, {
    onNone: () => mentionName(label),
    onSome: (id) => `<@${id}>`,
  });
});

export const withSlackMentions = Effect.fn("web/slackMentions")(function* (
  bot: Pick<SlackWorkspaceBot, "memberSlackId">,
  organizationId: string,
  text: string,
) {
  let out = "";
  let at = 0;
  const found = new Map<string, Option.Option<string>>();

  for (const link of mentionLinksIn(text)) {
    const mention = decodeMention(link.target, null);
    const written = yield* writtenInSlack(bot, organizationId, found, mention, link.label);

    if (written === undefined) continue;
    out += text.slice(at, link.start) + written;
    at = link.end;
  }

  return out + text.slice(at);
});

function openedIn(agent: Agent, clientKey: string) {
  const [messageId] = managerChatIdsOf(clientKey);

  return agent.kind === AGENT_KIND.MANAGER && messageId !== undefined
    ? { kind: LINK_DESTINATION.MESSAGE, agentId: agent.id, messageId }
    : { kind: LINK_DESTINATION.AGENT, agentId: agent.id };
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
  let threadTs = input.thread;
  let keptFor: string;

  if (input.member !== undefined) {
    const userId = namedMember(input.member);

    if (!(yield* isWorkspaceMember(userId, agent.organizationId))) {
      return Result.fail<string>(SLACK_MESSAGE_REFUSAL.NOT_MEMBER);
    }

    if (!(yield* slackNotificationsOn(userId))) {
      return Result.fail<string>(SLACK_MESSAGE_REFUSAL.NOTIFICATIONS_OFF);
    }

    keptFor = userId;

    posted = yield* bot.dm(userId, content, input.thread);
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
        ? yield* bot.post(channel.success.id, content)
        : yield* bot.reply(channel.success.id, threadTs, content);
  }

  if (Option.isNone(posted)) return Result.fail<string>(SLACK_MESSAGE_REFUSAL.NOT_POSTED);

  return Result.succeed({ message: posted.value, threadTs, keptFor, unsent });
});

interface SharedFile {
  readonly picture: PictureToKeep | undefined;
  readonly upload: SlackUpload;
}

const storeBurnedSlackVideo = (
  door: InboxSandboxDoor,
  path: string,
  marks: readonly RecordingMark[],
): Effect.Effect<
  { readonly blobKey: string; readonly byteCount: number } | undefined,
  never,
  AttachmentUploads
> =>
  Effect.gen(function* () {
    const sandbox = yield* Effect.tryPromise(() => door());
    const resolved = posix.resolve(sandbox.checkout, path);
    const uploadBurned = sandbox.selfUpload?.uploadBurnedVideo;

    if (uploadBurned !== undefined) {
      const reserved = yield* reserveAttachmentUpload;
      const store = yield* BlobStore;

      const presigned = yield* store.presignPut(reserved.blobKey, {
        contentType: MP4_TYPE,
        maxBytes: MAX_MEDIA_FILE_BYTES,
        validForSeconds: SANDBOX_UPLOAD_SECONDS,
      });

      const uploaded = yield* Effect.tryPromise(() => uploadBurned(resolved, marks, presigned));

      if (!uploaded) return undefined;
      const head = yield* store.head(reserved.blobKey);

      if (Option.isSome(head) && head.value.size > 0 && head.value.size <= MAX_MEDIA_FILE_BYTES) {
        return { blobKey: reserved.blobKey, byteCount: head.value.size };
      }

      return undefined;
    }

    const renderBurned = sandbox.burnedVideo;

    if (renderBurned === undefined) return undefined;
    const burned = yield* Effect.tryPromise(() => renderBurned({ path: resolved, marks }));

    if (burned === null || burned.byteLength === 0 || burned.byteLength > MAX_MEDIA_FILE_BYTES) {
      return undefined;
    }

    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;
    yield* store.put(reserved.blobKey, burned, MP4_TYPE);

    return { blobKey: reserved.blobKey, byteCount: burned.byteLength };
  }).pipe(
    Effect.tapError(() =>
      Effect.logWarning("A Slack recording's burned-in MP4 was not rendered; using fallback."),
    ),
    Effect.catch(() => Effect.succeed(undefined)),
  );

const storeBurnedComparisonSlackVideo = (
  door: InboxSandboxDoor,
  options: {
    readonly beforePath: string;
    readonly afterPath: string;
    readonly beforeMarks: readonly RecordingMark[];
    readonly afterMarks: readonly RecordingMark[];
    readonly beforeLabel?: string | undefined;
    readonly afterLabel?: string | undefined;
  },
): Effect.Effect<
  { readonly blobKey: string; readonly byteCount: number } | undefined,
  never,
  AttachmentUploads
> =>
  Effect.gen(function* () {
    const sandbox = yield* Effect.tryPromise(() => door());
    const resolvedBefore = posix.resolve(sandbox.checkout, options.beforePath);
    const resolvedAfter = posix.resolve(sandbox.checkout, options.afterPath);

    const burnOptions = {
      beforePath: resolvedBefore,
      afterPath: resolvedAfter,
      beforeMarks: options.beforeMarks,
      afterMarks: options.afterMarks,
      beforeLabel: options.beforeLabel,
      afterLabel: options.afterLabel,
    };

    const uploadBurned = sandbox.selfUpload?.uploadBurnedComparisonVideo;

    if (uploadBurned !== undefined) {
      const reserved = yield* reserveAttachmentUpload;
      const store = yield* BlobStore;

      const presigned = yield* store.presignPut(reserved.blobKey, {
        contentType: MP4_TYPE,
        maxBytes: MAX_MEDIA_FILE_BYTES,
        validForSeconds: SANDBOX_UPLOAD_SECONDS,
      });

      const uploaded = yield* Effect.tryPromise(() => uploadBurned(burnOptions, presigned));

      if (!uploaded) return undefined;
      const head = yield* store.head(reserved.blobKey);

      if (Option.isSome(head) && head.value.size > 0 && head.value.size <= MAX_MEDIA_FILE_BYTES) {
        return { blobKey: reserved.blobKey, byteCount: head.value.size };
      }

      return undefined;
    }

    const renderBurned = sandbox.burnedComparisonVideo;

    if (renderBurned === undefined) return undefined;
    const burned = yield* Effect.tryPromise(() => renderBurned(burnOptions));

    if (burned === null || burned.byteLength === 0 || burned.byteLength > MAX_MEDIA_FILE_BYTES) {
      return undefined;
    }

    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;
    yield* store.put(reserved.blobKey, burned, MP4_TYPE);

    return { blobKey: reserved.blobKey, byteCount: burned.byteLength };
  }).pipe(
    Effect.tapError(() =>
      Effect.logWarning(
        "A Slack comparison recording's side-by-side MP4 was not rendered; using fallback.",
      ),
    ),
    Effect.catch(() => Effect.succeed(undefined)),
  );

const storedFiles = Effect.fn("web/slackAgentFiles")(function* (
  sandbox: InboxSandboxDoor,
  agent: Agent,
  paths: readonly string[],
  comparisons: NonNullable<SendSlackMessageInput["comparisons"]> = [],
) {
  const files: SharedFile[] = [];

  for (const path of paths) {
    const stored = yield* storeSandboxMediaFile(sandbox, path, SLACK_FILE_REFUSAL);

    if (Result.isFailure(stored)) return Result.fail<string>(stored.failure);
    const { stored: saved, picture } = stored.success;
    const baseName = posix.basename(path);

    const isVideo =
      picture !== undefined &&
      (picture.contentType === CONVERSATION_MEDIA_TYPE.WEBM ||
        picture.contentType === CONVERSATION_MEDIA_TYPE.MP4);

    if (!isVideo) {
      files.push({
        picture,
        upload: { name: baseName, stored: { blobKey: saved.blobKey, byteCount: saved.byteCount } },
      });
      continue;
    }

    const marks = yield* readConversationPictureMarks(agent.conversationId, picture.sha256).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed((): readonly RecordingMark[] => []),
    );

    if (marks.length > 0) {
      const burned = yield* storeBurnedSlackVideo(sandbox, path, marks);

      if (burned !== undefined) {
        files.push({
          picture,
          upload: { name: slackMp4Filename(baseName), stored: burned },
        });
        continue;
      }
    }

    if (picture.contentType === CONVERSATION_MEDIA_TYPE.WEBM && saved.phone !== undefined) {
      files.push({
        picture,
        upload: {
          name: slackMp4Filename(baseName),
          stored: { blobKey: saved.phone.blobKey, byteCount: saved.phone.byteCount },
        },
      });
      continue;
    }

    files.push({
      picture,
      upload: { name: baseName, stored: { blobKey: saved.blobKey, byteCount: saved.byteCount } },
    });
  }

  for (const pair of comparisons) {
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

    const beforeMarks =
      beforePicture === undefined
        ? []
        : yield* readConversationPictureMarks(agent.conversationId, beforePicture.sha256).pipe(
            Effect.tapError(logStoreFailure),
            Effect.orElseSucceed((): readonly RecordingMark[] => []),
          );

    const afterMarks =
      afterPicture === undefined
        ? []
        : yield* readConversationPictureMarks(agent.conversationId, afterPicture.sha256).pipe(
            Effect.tapError(logStoreFailure),
            Effect.orElseSucceed((): readonly RecordingMark[] => []),
          );

    const burned = yield* storeBurnedComparisonSlackVideo(sandbox, {
      beforePath: pair.before,
      afterPath: pair.after,
      beforeMarks,
      afterMarks,
      beforeLabel: pair.before_label,
      afterLabel: pair.after_label,
    });

    const baseName = posix.basename(pair.after);

    if (burned !== undefined) {
      files.push({
        picture: afterPicture,
        upload: { name: slackMp4Filename(baseName), stored: burned },
      });
      continue;
    }

    if (
      afterPicture?.contentType === CONVERSATION_MEDIA_TYPE.WEBM &&
      afterSaved.phone !== undefined
    ) {
      files.push({
        picture: afterPicture,
        upload: {
          name: slackMp4Filename(baseName),
          stored: { blobKey: afterSaved.phone.blobKey, byteCount: afterSaved.phone.byteCount },
        },
      });
      continue;
    }

    files.push({
      picture: afterPicture,
      upload: {
        name: baseName,
        stored: { blobKey: afterSaved.blobKey, byteCount: afterSaved.byteCount },
      },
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
    const kept = yield* keepStoredPictures(target, pictures);

    if (Option.isSome(kept)) return kept.value;
    yield* Effect.logWarning("A Slack message's files were not kept: the transcript is full.");

    return [];
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => []),
  );

interface SlackAgentPoster {
  readonly agent: Agent;
  readonly managerApp: boolean;
}

const chatOfSlackPost = (
  manager: SlackAgentPoster,
  posted: SlackMessage,
  thread: SlackThread,
  clientKey: string,
  said: { readonly text: string; readonly attachments: readonly ManagerChatAttachment[] },
): Effect.Effect<void, never, DatabaseServices> =>
  Effect.gen(function* () {
    const [id = clientKey] = managerChatIdsOf(clientKey);

    const root = yield* claimSlackThreadChatRoot({
      ...thread,
      agentId: manager.agent.id,
      root: id,
    });

    const written = yield* writeManagerSaid(manager.agent, {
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
      agentId: manager.agent.id,
      chatId: written.id,
      organizationId: thread.organizationId,
      channelId: posted.channel,
      ts: posted.ts,
      managerApp: manager.managerApp,
      direct: true,
    });
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

export function runSendSlackMessage(
  call: Pick<AgentCall, "caller" | "clientKey">,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, SlackBot | DatabaseServices> {
  const read = readInput(input);

  if (
    Result.isFailure(read) ||
    (read.success.channel !== undefined && read.success.member !== undefined) ||
    (read.success.files?.length ?? 0) + (read.success.comparisons?.length ?? 0) >
      SLACK_MESSAGE_FILES
  ) {
    return Effect.succeed(agentToolRejected(SLACK_MESSAGE_REFUSAL.UNREADABLE));
  }

  const agent = callerAgent(call.caller);

  if (agent === undefined)
    return Effect.succeed(agentToolRejected(SLACK_MESSAGE_REFUSAL.NOT_AGENT));

  return orStoreRefusal(
    Effect.gen(function* () {
      const reached = yield* reachSlack(agent);

      if (Result.isFailure(reached)) return agentToolRejected(reached.failure);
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
      const pages = yield* slackPageFilesOf(agent.userId, agent.organizationId, written);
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

        const poster = { agent, managerApp: reach.bot.managerApp };
        const said = { text: read.success.text, attachments };
        yield* chatOfSlackPost(poster, message, where, call.clientKey, said);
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
