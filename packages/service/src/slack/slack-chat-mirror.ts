import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { Database } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { readAgent } from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import {
  recordSlackChatMessage,
  removeSlackMemberToken,
  slackHeardOfChatMessage,
  slackPostOfChatMessage,
  slackThreadOfChatRoot,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { slackChatMessage } from "@repo/database/schemas/slack-installation";
import { slackAvatarUrl } from "@repo/features/account-picture";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { fileMarker, fileMarkers } from "@repo/features/file-marker";
import {
  INBOX_MESSAGE_AUTHOR,
  inboxAnswersSchema,
  inboxReadAskSchema,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Clock, Effect, Option, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { readAccountPicture } from "../accounts/account-person.js";
import { agentAnswerReach, onPrivateSide, sharedAbroad } from "../agents/answer-reach.js";
import { SANDBOX_DOOR_MAX_BYTES } from "../agents/workspace-mcp/sandbox-door.js";
import { workspaceStepOf } from "../agents/written-mentions.js";
import { logStoreFailure } from "../http/store-failure.js";
import { withSharedPageLinks } from "../pages/page-share-links.js";
import {
  SLACK_MEMBER_REFUSAL,
  type SlackAgentBot,
  type SlackBlock,
  SlackBot,
  type SlackBotService,
  type SlackMemberRefusal,
  type SlackMessage,
  type SlackMessageContent,
  type SlackTeammate,
  type SlackUpload,
  type SlackWorkspaceBot,
  slackFailureWords,
} from "./slack-bot.js";
import {
  type ChatAsk,
  type ChatAskPlace,
  chatAnswerBlocks,
  chatAskBlocks,
  chatAskOf,
  chatAskSettled,
} from "./slack-chat-asks.js";
import {
  SLACK_MARKDOWN_CHARS,
  slackClipped,
  slackControlsPlain,
  slackEditedBlock,
  slackMarkdownBlock,
  slackOpenInBlock,
} from "./slack-markdown.js";
import { slackMentionNaming, slackMentionsNamed } from "./slack-mention-names.js";
import { withSlackMentions } from "./slack-message-tool.js";
import { slackPageFilesOf } from "./slack-page-files.js";
import type { SlackSender } from "./slack-sender.js";

const NOTIFICATION_CHARS = 2_500;

const ANSWERED_NOTIFICATION = "Answered";

const SLACK_NAME_CHARS = 80;

const ATTACHMENT_EXTENSION: ReadonlyMap<string, string> = new Map([
  [AGENT_ATTACHMENT_TYPE.PNG, "png"],
  [AGENT_ATTACHMENT_TYPE.JPEG, "jpg"],
  [AGENT_ATTACHMENT_TYPE.WEBP, "webp"],
  [AGENT_ATTACHMENT_TYPE.GIF, "gif"],
  [AGENT_ATTACHMENT_TYPE.PDF, "pdf"],
  [AGENT_ATTACHMENT_TYPE.TEXT, "txt"],
]);

const HAS_EXTENSION = /\.[^.\s]{1,16}$/u;

const NO_PLACE: ChatAskPlace = { link: undefined, workspace: undefined };

export type ChatReplyAuthor =
  | {
      readonly member: string;
      readonly userId?: string | undefined;
      readonly messageId?: string | undefined;
      readonly attachments?: readonly HandedFile[];
      readonly answer?: readonly SlackBlock[] | undefined;
    }
  | {
      readonly manager: true;
      readonly messageId: string;
      readonly pictures?: Effect.Effect<readonly SlackUpload[], never, DatabaseServices>;
    };

type PostedAuthor =
  | Extract<ChatReplyAuthor, { readonly member: string }>
  | {
      readonly manager: true;
      readonly messageId: string;
      readonly uploads?: readonly SlackUpload[];
    };

const findMirroredChatAsk = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    key: Schema.String,
    text: Schema.String,
    threadRoot: Schema.NullOr(Schema.String),
    edited: Schema.Boolean,
  }),
  execute: (itemId) =>
    Database.use((db) =>
      db
        .select({
          userId: inboxItem.userId,
          agentId: inboxItem.agentId,
          key: inboxItem.key,
          text: inboxMessage.text,
          threadRoot: inboxMessage.threadRoot,
          edited: sql<boolean>`${inboxMessage.editedAt} is not null`,
        })
        .from(inboxItem)
        .innerJoin(
          slackChatMessage,
          and(
            eq(slackChatMessage.agentId, inboxItem.agentId),
            eq(slackChatMessage.chatId, inboxItem.key),
          ),
        )
        .innerJoin(
          inboxMessage,
          and(eq(inboxMessage.agentId, inboxItem.agentId), eq(inboxMessage.chatId, inboxItem.key)),
        )
        .where(eq(inboxItem.id, itemId)),
    ),
});

const ASK_MESSAGE = alias(inboxMessage, "answered_ask");

const ChatAnswerSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  chatId: Schema.String,
  authorName: Schema.String,
  authorUserId: Schema.NullOr(Schema.String),
  text: Schema.String,
  answers: inboxAnswersSchema,
  ask: Schema.NullOr(inboxReadAskSchema),
});

type ChatAnswer = typeof ChatAnswerSchema.Type;

function chatAnswerColumns() {
  return {
    userId: inboxItem.userId,
    agentId: sql<string>`${inboxMessage.agentId}`,
    chatId: sql<string>`${inboxMessage.chatId}`,
    authorName: sql<string>`${inboxMessage.authorName}`,
    authorUserId: inboxMessage.userId,
    text: inboxMessage.text,
    answers: inboxMessage.answers,
    ask: ASK_MESSAGE.ask,
  };
}

const answeredAskJoin = sql`${ASK_MESSAGE.id}::text = ${inboxMessage.answers}->>'ask'`;

const chatAnswerHeld = and(
  isNotNull(inboxMessage.chatId),
  isNotNull(inboxMessage.answers),
  eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
);

const findLatestChatAnswer = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: ChatAnswerSchema,
  execute: (itemId) =>
    Database.use((db) =>
      db
        .select(chatAnswerColumns())
        .from(inboxMessage)
        .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .leftJoin(ASK_MESSAGE, answeredAskJoin)
        .where(and(eq(inboxMessage.itemId, itemId), chatAnswerHeld))
        .orderBy(desc(inboxMessage.createdAt))
        .limit(1),
    ),
});

const findChatAnswer = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: ChatAnswerSchema,
  execute: (messageId) =>
    Database.use((db) =>
      db
        .select(chatAnswerColumns())
        .from(inboxMessage)
        .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .leftJoin(ASK_MESSAGE, answeredAskJoin)
        .where(and(eq(inboxMessage.id, messageId), chatAnswerHeld)),
    ),
});

interface MirroredAttachment {
  readonly marker: string;
  readonly upload: SlackUpload | undefined;
}

function memberFaceOf(
  bot: SlackWorkspaceBot,
  userId: string | undefined,
): Effect.Effect<string | undefined, never, DatabaseServices> {
  if (userId === undefined) return Effect.succeed(undefined);

  const slackCard = Effect.flatMap(bot.memberSlackId(userId), (slackUserId) =>
    Option.isSome(slackUserId) ? bot.userCard(slackUserId.value) : Effect.succeedNone,
  ).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning("A member's Slack face was not read, so their own picture stands in", {
          failure: slackFailureWords(failure),
        }),
        Option.none<SlackTeammate>(),
      ),
    ),
  );

  return Effect.gen(function* () {
    const card = yield* slackCard;
    const slackFace = slackAvatarUrl(Option.getOrUndefined(card)?.avatar);

    if (slackFace !== undefined) return slackFace;

    return yield* readAccountPicture(userId).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => undefined),
    );
  });
}

function memberSender(
  bot: SlackWorkspaceBot,
  author: Extract<ChatReplyAuthor, { readonly member: string }>,
): Effect.Effect<SlackSender, never, DatabaseServices> {
  const name = author.member.slice(0, SLACK_NAME_CHARS).trimEnd();

  return Effect.map(memberFaceOf(bot, author.userId), (iconUrl) =>
    iconUrl === undefined ? { name } : { name, iconUrl },
  );
}

function slackUploadOf(attachment: HandedFile): SlackUpload | undefined {
  const extension = ATTACHMENT_EXTENSION.get(attachment.mediaType);

  const name =
    extension === undefined || HAS_EXTENSION.test(attachment.name)
      ? attachment.name
      : `${attachment.name}.${extension}`;

  if (attachment.data === "") {
    const { stored } = attachment;

    return stored === undefined
      ? undefined
      : {
          name,
          title: attachment.name,
          stored: { blobKey: stored.blobKey, byteCount: stored.byteCount },
        };
  }

  const bytes = new Uint8Array(Buffer.from(attachment.data, "base64"));

  if (bytes.byteLength > SANDBOX_DOOR_MAX_BYTES) return undefined;

  return { name, title: attachment.name, bytes };
}

function mirroredAttachments(author: PostedAuthor): readonly MirroredAttachment[] {
  if (!("member" in author)) {
    return (author.uploads ?? []).map((upload) => ({ marker: upload.name, upload }));
  }

  return (author.attachments ?? []).map((attachment) => ({
    marker: attachment.name,
    upload: slackUploadOf(attachment),
  }));
}

function postedOf(author: ChatReplyAuthor, uploads: readonly SlackUpload[]): PostedAuthor {
  return "member" in author ? author : { manager: true, messageId: author.messageId, uploads };
}

function uploadsOf(mirrored: readonly MirroredAttachment[]): readonly SlackUpload[] {
  return mirrored.flatMap(({ upload }) => (upload === undefined ? [] : [upload]));
}

function withoutMarkers(text: string, names: ReadonlySet<string>): string {
  let words = "";
  let at = 0;

  for (const marker of fileMarkers(text)) {
    if (!names.has(marker.name)) continue;
    words += text.slice(at, marker.start);
    at = marker.end;

    if (text[at] === " " && (words === "" || words.endsWith(" "))) at += 1;
  }

  return (words + text.slice(at)).trim();
}

function withSharedUnmarked(
  text: string,
  mirrored: readonly MirroredAttachment[],
  unsent: readonly SlackUpload[],
): string {
  const unshared = mirrored.filter(({ upload }) => upload === undefined || unsent.includes(upload));
  const kept = new Set(unshared.map(({ marker }) => marker));
  const shared = new Set(mirrored.flatMap(({ marker }) => (kept.has(marker) ? [] : [marker])));
  const written = new Set(fileMarkers(text).map(({ name }) => name));

  const lead = new Set(
    unshared.flatMap(({ marker, upload }) =>
      upload === undefined || written.has(marker) ? [] : [fileMarker(marker)],
    ),
  );

  return [...lead, withoutMarkers(text, shared)].filter((part) => part !== "").join(" ");
}

export function managerWordsNamed(
  manager: Agent,
  text: string,
): Effect.Effect<string, StoreFailure, SlackBot | DatabaseServices> {
  return slackMentionsNamed(
    Effect.gen(function* () {
      const bot = yield* (yield* SlackBot).forAgent(manager);
      const installation = yield* workspaceSlackInstallation(manager.organizationId);
      const teamId = Option.getOrUndefined(installation)?.teamId;

      return yield* slackMentionNaming(bot, manager.organizationId, manager.userId, teamId);
    }),
    text,
  );
}

function chatMessagePlace(manager: Agent, messageId: string) {
  return workspaceStepOf(manager.userId, manager.organizationId).pipe(
    Effect.map(
      (workspace): ChatAskPlace => ({
        workspace,
        link: linkOf({ kind: LINK_DESTINATION.MESSAGE, agentId: manager.id, messageId }, workspace),
      }),
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed((): ChatAskPlace => NO_PLACE),
  );
}

interface ChatReplyDrawing {
  readonly edited: boolean;
  readonly sharedAt?: number | undefined;
  readonly foreseen?: ((chatAsk: ChatAsk) => ChatAsk) | undefined;
}

const AS_POSTED: ChatReplyDrawing = { edited: false };

function chatReplyContent(
  bot: SlackWorkspaceBot,
  organizationId: string,
  manager: Agent,
  text: string,
  author: PostedAuthor,
  direct: boolean,
  drawn: ChatReplyDrawing,
): Effect.Effect<SlackMessageContent, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const plain = "member" in author ? slackControlsPlain(text) : text;
    const sharedAt = drawn.sharedAt ?? (yield* Clock.currentTimeMillis);

    const shared =
      "manager" in author
        ? yield* withSharedPageLinks({ manager, organizationId, sharedAt }, plain)
        : plain;

    const linked = shared.length > SLACK_MARKDOWN_CHARS ? plain : shared;
    const mentioned = yield* withSlackMentions(bot, organizationId, linked);

    const place =
      "manager" in author && !direct
        ? yield* chatMessagePlace(manager, author.messageId)
        : NO_PLACE;

    const { link } = place;

    const mirrored = mirroredAttachments(author);
    const mark = drawn.edited ? [slackEditedBlock()] : [];
    const uploads = uploadsOf(mirrored);
    const lead = "member" in author ? (author.answer ?? []) : [];

    const asked =
      "manager" in author
        ? Option.match(yield* chatAskOf(manager, author.messageId), {
            onNone: () => [],
            onSome: (chatAsk) => chatAskBlocks(drawn.foreseen?.(chatAsk) ?? chatAsk, place),
          })
        : [];

    const opener = asked.length > 0 || link === undefined ? [] : [slackOpenInBlock(link)];

    const said = (unsent: readonly SlackUpload[]) => {
      const words = withSharedUnmarked(mentioned, mirrored, unsent);

      const said =
        words === "" ? (lead.length === 0 ? [] : mark) : [slackMarkdownBlock(words), ...mark];

      return {
        text: slackClipped(
          words === "" && lead.length > 0 ? ANSWERED_NOTIFICATION : words,
          NOTIFICATION_CHARS,
        ),
        blocks: [...lead, ...said, ...asked, ...opener],
      };
    };

    return {
      ...said([]),
      ...(uploads.length === 0 ? undefined : { files: uploads, withUnsent: said }),
    };
  });
}

function posterOf(
  manager: Agent,
  organizationId: string,
  managerApp: boolean,
): Effect.Effect<Option.Option<SlackWorkspaceBot>, StoreFailure, SlackBot | DatabaseServices> {
  return Effect.gen(function* () {
    const slack = yield* SlackBot;
    const current = yield* slack.forAgent(manager);

    if (current.managerApp === managerApp) return Option.some(current);

    if (managerApp) return Option.none();

    return Option.some(yield* slack.forWorkspace(organizationId));
  });
}

const MEMBER_VOICE_UNUSED = Option.none<boolean>();

function memberVoiceRefused(
  organizationId: string,
  userId: string,
  grant: string | undefined,
  refusal: SlackMemberRefusal,
): Effect.Effect<Option.Option<boolean>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    yield* Effect.logWarning("Slack refused a member's own words", refusal.message);

    if (refusal.reason === SLACK_MEMBER_REFUSAL.UNANSWERED) return Option.some(false);

    if (refusal.reason === SLACK_MEMBER_REFUSAL.REVOKED && grant !== undefined) {
      yield* removeSlackMemberToken(organizationId, userId, grant);
    }

    return MEMBER_VOICE_UNUSED;
  });
}

interface MemberPost {
  readonly slack: SlackBotService;
  readonly manager: Agent;
  readonly organizationId: string;
  readonly channelId: string;
  readonly threadTs: string;
  readonly userId: string;
  readonly messageId: string;
  readonly content: SlackMessageContent;
}

function postedAsMember(
  post: MemberPost,
): Effect.Effect<Option.Option<boolean>, StoreFailure, DatabaseServices> {
  const { slack, manager, organizationId, userId, messageId } = post;

  return Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const posted = Effect.gen(function* () {
      const voice = yield* slack.memberVoice(organizationId, userId);

      if (Option.isNone(voice)) return MEMBER_VOICE_UNUSED;

      const sent = yield* Effect.result(
        voice.value.reply(post.channelId, post.threadTs, post.content),
      );

      if (Result.isFailure(sent)) {
        return yield* memberVoiceRefused(organizationId, userId, voice.value.grant, sent.failure);
      }

      const message: SlackMessage = sent.success;

      yield* recordSlackChatMessage({
        agentId: manager.id,
        chatId: messageId,
        organizationId,
        channelId: message.channel,
        ts: message.ts,
        managerApp: false,
        direct: false,
        asMember: true,
      });

      return Option.some(true);
    });

    return yield* sql.withTransaction(posted);
  });
}

export function postChatReplyToSlack(
  manager: Agent,
  threadRoot: string,
  text: string,
  author: ChatReplyAuthor,
): Effect.Effect<boolean, never, SlackBot | DatabaseServices> {
  if (onPrivateSide(manager)) return Effect.succeed(false);

  return Effect.gen(function* () {
    const thread = yield* slackThreadOfChatRoot(manager.id, threadRoot);

    const pending = "manager" in author && author.pictures !== undefined;
    const answers = "member" in author && author.answer !== undefined;

    const shares =
      answers || pending || uploadsOf(mirroredAttachments(postedOf(author, []))).length > 0;

    if (Option.isNone(thread) || (text.trim() === "" && !shares)) return false;
    const slack = yield* SlackBot;
    const { organizationId, channelId, threadTs } = thread.value;

    const bot: SlackAgentBot =
      "member" in author
        ? { ...(yield* slack.forWorkspace(organizationId)), managerApp: false }
        : yield* slack.forAgent(manager);

    if (!bot.connected) return false;

    const shown = postedOf(
      author,
      "manager" in author
        ? [
            ...(author.pictures === undefined ? [] : yield* author.pictures),
            ...(yield* slackPageFilesOf(
              manager.userId,
              organizationId,
              text,
              sharedAbroad(agentAnswerReach(manager)),
            )),
          ]
        : [],
    );

    if (text.trim() === "" && !answers && uploadsOf(mirroredAttachments(shown)).length === 0) {
      return false;
    }

    const content = yield* chatReplyContent(
      bot,
      organizationId,
      manager,
      text,
      shown,
      false,
      AS_POSTED,
    );

    if (
      "member" in author &&
      author.userId !== undefined &&
      author.messageId !== undefined &&
      (content.files ?? []).length === 0
    ) {
      const own = yield* postedAsMember({
        slack,
        manager,
        organizationId,
        channelId,
        threadTs,
        userId: author.userId,
        messageId: author.messageId,
        content,
      });

      if (Option.isSome(own)) return own.value;
    }

    const sender = "member" in author ? yield* memberSender(bot, author) : undefined;

    const posted = yield* bot
      .reply(channelId, threadTs, sender === undefined ? content : { ...content, sender })
      .pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning("A chat reply was not mirrored in Slack", {
              failure: slackFailureWords(failure),
            }),
            Option.none<SlackMessage>(),
          ),
        ),
      );

    if (Option.isSome(posted) && author.messageId !== undefined) {
      yield* recordSlackChatMessage({
        agentId: manager.id,
        chatId: author.messageId,
        organizationId,
        channelId: posted.value.channel,
        ts: posted.value.ts,
        managerApp: bot.managerApp,
        direct: false,
      }).pipe(Effect.tapError(logStoreFailure), Effect.ignore);

      if ("manager" in author && (yield* chatAskSettled(manager, author.messageId))) {
        yield* updateChatReplyInSlack(manager, author.messageId, text, AS_POSTED);
      }
    }

    return Option.isSome(posted);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

export const postMemberChatReplyToSlack = (
  userId: string,
  manager: Agent,
  threadRoot: string,
  messageId: string | undefined,
  words: { readonly text: string; readonly attachments?: readonly HandedFile[] },
) =>
  Effect.gen(function* () {
    const names = yield* readAccountNames([userId]);
    const member = names.get(userId);

    if (member === undefined) return;
    yield* postChatReplyToSlack(manager, threadRoot, words.text, {
      member,
      userId,
      messageId,
      attachments: words.attachments ?? [],
    });
  });

export function editChatReplyInSlack(
  manager: Agent,
  messageId: string,
  text: string,
): Effect.Effect<boolean, never, SlackBot | DatabaseServices> {
  return updateChatReplyInSlack(manager, messageId, text, { edited: true });
}

function reactedAsMember(
  slack: SlackBotService,
  organizationId: string,
  userId: string,
  place: { readonly channelId: string; readonly ts: string },
  reaction: { readonly emoji: string; readonly reacted: boolean },
): Effect.Effect<Option.Option<boolean>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const voice = yield* slack.memberVoice(organizationId, userId);

    if (Option.isNone(voice)) return MEMBER_VOICE_UNUSED;

    const done = yield* Effect.result(
      voice.value.react(place.channelId, place.ts, reaction.emoji, reaction.reacted),
    );

    if (Result.isFailure(done)) {
      return yield* memberVoiceRefused(organizationId, userId, voice.value.grant, done.failure);
    }

    return Option.some(true);
  });
}

export function mirrorChatReactionToSlack(
  manager: Agent,
  messageId: string,
  emoji: string,
  reacted: boolean,
  memberId?: string,
): Effect.Effect<boolean, never, DatabaseServices> {
  if (onPrivateSide(manager)) return Effect.succeed(false);

  return Effect.gen(function* () {
    const slack = yield* Effect.serviceOption(SlackBot);

    if (Option.isNone(slack) || !slack.value.configured) return false;

    const posted = yield* slackPostOfChatMessage(manager.id, messageId);

    const place = Option.isSome(posted)
      ? posted
      : yield* slackHeardOfChatMessage(manager.id, messageId);

    if (Option.isNone(place)) return false;
    const { organizationId, channelId, ts, managerApp } = place.value;

    const bot = yield* posterOf(manager, organizationId, managerApp).pipe(
      Effect.provideService(SlackBot, slack.value),
    );

    if (Option.isNone(bot) || !bot.value.connected) return false;

    const own =
      memberId === undefined
        ? MEMBER_VOICE_UNUSED
        : yield* reactedAsMember(
            slack.value,
            organizationId,
            memberId,
            { channelId, ts },
            { emoji, reacted },
          );

    if (reacted) {
      return Option.isSome(own) ? own.value : yield* bot.value.react(channelId, ts, emoji);
    }

    const unreacted = yield* bot.value.unreact(channelId, ts, emoji);

    return Option.getOrElse(own, () => false) || unreacted;
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

function updateChatReplyInSlack(
  manager: Agent,
  messageId: string,
  text: string,
  drawn: ChatReplyDrawing,
): Effect.Effect<boolean, never, SlackBot | DatabaseServices> {
  if (onPrivateSide(manager)) return Effect.succeed(false);

  return Effect.gen(function* () {
    const post = yield* slackPostOfChatMessage(manager.id, messageId);

    if (Option.isNone(post)) return false;
    const { organizationId, channelId, ts, managerApp, direct, postedAt } = post.value;
    const bot = yield* posterOf(manager, organizationId, managerApp);

    if (Option.isNone(bot) || !bot.value.connected) return false;

    const author = { manager: true, messageId } as const;

    const content = yield* chatReplyContent(
      bot.value,
      organizationId,
      manager,
      text,
      author,
      direct,
      { ...drawn, sharedAt: postedAt.getTime() },
    );

    return yield* bot.value.update(channelId, ts, content);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

function answerBlocksOf({ ask, answers }: ChatAnswer): readonly SlackBlock[] {
  return ask === null ? [] : chatAnswerBlocks(ask, answers);
}

export function postChatAnswerToSlack(
  itemId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.gen(function* () {
    const slack = yield* Effect.serviceOption(SlackBot);

    if (Option.isNone(slack) || !slack.value.configured) return;
    const asked = yield* findMirroredChatAsk(itemId);
    const answer = yield* findLatestChatAnswer(itemId);

    if (Option.isNone(asked) || Option.isNone(answer) || asked.value.threadRoot === null) return;
    const { userId, agentId, threadRoot } = asked.value;
    const { chatId, authorName, authorUserId, text } = answer.value;

    if (Option.isSome(yield* slackPostOfChatMessage(agentId, chatId))) return;
    const manager = yield* readAgent(userId, agentId);

    if (Option.isNone(manager)) return;
    const blocks = answerBlocksOf(answer.value);

    yield* postChatReplyToSlack(manager.value, threadRoot, text, {
      member: authorName,
      userId: authorUserId ?? undefined,
      messageId: chatId,
      answer: blocks,
    }).pipe(Effect.provideService(SlackBot, slack.value));
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

interface MemberMessageEdit {
  readonly chatId: string;
  readonly authorName: string;
  readonly authorUserId: string | null;
  readonly text: string;
  readonly attachments?: readonly ManagerChatAttachment[];
  readonly answer?: readonly SlackBlock[];
}

export function editMemberMessageInSlack(
  manager: Agent,
  message: MemberMessageEdit,
): Effect.Effect<void, never, DatabaseServices> {
  if (onPrivateSide(manager)) return Effect.void;

  return Effect.gen(function* () {
    const slack = yield* Effect.serviceOption(SlackBot);

    if (Option.isNone(slack) || !slack.value.configured) return;
    const { chatId, authorName, authorUserId, attachments = [], answer } = message;
    const post = yield* slackPostOfChatMessage(manager.id, chatId);

    if (Option.isNone(post)) return;
    const { organizationId, channelId, ts, managerApp, asMember } = post.value;

    const bot = yield* posterOf(manager, organizationId, managerApp).pipe(
      Effect.provideService(SlackBot, slack.value),
    );

    if (Option.isNone(bot) || !bot.value.connected) return;

    const attached = new Set(attachments.flatMap(({ name }) => (name === undefined ? [] : [name])));

    const content = yield* chatReplyContent(
      bot.value,
      organizationId,
      manager,
      withoutMarkers(message.text, attached),
      { member: authorName, messageId: chatId, answer },
      false,
      { edited: !asMember },
    );

    if (!asMember) {
      yield* bot.value.update(channelId, ts, content);

      return;
    }

    if (authorUserId === null) return;
    const voice = yield* slack.value.memberVoice(organizationId, authorUserId);

    if (Option.isNone(voice)) return;
    const updated = yield* Effect.result(voice.value.update(channelId, ts, content));

    if (Result.isFailure(updated)) {
      yield* memberVoiceRefused(organizationId, authorUserId, voice.value.grant, updated.failure);
    }
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export function editChatAnswerInSlack(
  messageId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.gen(function* () {
    const answer = yield* findChatAnswer(messageId);

    if (Option.isNone(answer)) return;
    const manager = yield* readAgent(answer.value.userId, answer.value.agentId);

    if (Option.isNone(manager)) return;
    yield* editMemberMessageInSlack(manager.value, {
      ...answer.value,
      answer: answerBlocksOf(answer.value),
    });
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export function redrawChatAskInSlack(
  itemId: string,
  foreseen?: (chatAsk: ChatAsk) => ChatAsk,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.gen(function* () {
    const slack = yield* Effect.serviceOption(SlackBot);

    if (Option.isNone(slack) || !slack.value.configured) return;
    const mirrored = yield* findMirroredChatAsk(itemId);

    if (Option.isNone(mirrored)) return;
    const { userId, agentId, key, text, edited } = mirrored.value;
    const manager = yield* readAgent(userId, agentId);

    if (Option.isNone(manager)) return;
    yield* updateChatReplyInSlack(manager.value, key, text, { edited, foreseen }).pipe(
      Effect.provideService(SlackBot, slack.value),
    );
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}
