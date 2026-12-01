/**
 * slack-bot.ts -- our own Slack bot: the team its token answers for, and a member written to directly.
 *
 * The bot is our own Slack app, installed in each workspace's Slack team,
 * whose install grants that workspace its own bot token, kept sealed with
 * the installation (`@repo/database/models/slack-installation-store`). It is
 * apart from the Slack each member connects for their agents
 * (`integrations.ts`). Every call is made for one workspace
 * (`SlackBot.forWorkspace`), on the token opened for it with the
 * deployment's key ring as that workspace's bot is asked for; a workspace
 * whose token is not held, or will not open, is written nothing, and the
 * token is never logged or kept past the handle.
 *
 * Writing to a member finds their Slack user id the first time and keeps
 * it: through a Slack account they connected themselves under Settings ›
 * Integrations, whose own token `auth.test` answers their user id and team
 * for, the first in the bot's team taken; else by their email
 * (`users.lookupByEmail`), a miss kept and asked again only after
 * `SLACK_MEMBER_MISS_LIFETIME`. A member
 * with no match is written nothing.
 *
 * A member who writes to the bot is found by the id kept for them, else
 * through the Slack accounts the workspace's members connected themselves
 * whose ids are not kept yet (`memberOf`); the caller falls back to the
 * email Slack holds for them (`users.info`). The bot replies in the thread
 * they wrote in (`chat.postMessage` with `thread_ts`), reading the thread's
 * earlier messages (`conversations.replies`), one message there and the
 * thread it stands in (`conversations.replies` bounded to its timestamp),
 * and its link (`chat.getPermalink`), and a channel's name
 * (`conversations.info`). Settings lists the team's channels
 * (`conversations.list`), and an owner or admin puts the bot in a public one
 * (`conversations.join`) or takes it out of one (`conversations.leave`).
 *
 * Files go both ways as Slack's own external upload takes them: each file
 * is handed an address (`files.getUploadURLExternal`), its bytes are sent
 * there, and the files sent are shared together in a thread
 * (`files.completeUploadExternal`); a file a member shared is read from its
 * private address on the bot's token, on Slack's file host alone and held
 * to the bound its caller names.
 *
 * `dm`, `update`, those reads, replies, joins, and leaves, and the files
 * are best-effort: whatever fails, Slack, Connect, the token, or the store,
 * is logged by a fixed line and Slack's own error code, never Slack's words
 * or the token, and answers nothing. Note that none is to be yielded inside
 * a transaction, because each waits on Slack.
 */

import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import {
  type KeyRing,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  openSlackBot,
  recordSlackMemberLookup,
  slackMemberLookup,
  slackMemberOf,
  slackUnresolvedConnections,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { WireRecord } from "@repo/wire";
import {
  Config,
  Context,
  Data,
  DateTime,
  Duration,
  Effect,
  flow,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { readAccountPerson } from "../accounts/account-person.js";
import { type ConnectorService, IntegrationConnect } from "../integrations/integration-connect.js";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import { SlackApp } from "./slack-app.js";

/** How long a member whose email matched no one in the team is written nothing before Slack is asked again. */
const SLACK_MEMBER_MISS_LIFETIME = Duration.days(1);

/** Where Slack's Web API answers. */
const SLACK_API_ORIGIN = "https://slack.com";

/** The Web API methods the bot calls. */
const SLACK_METHOD = {
  AUTH_TEST: "auth.test",
  USERS_LOOKUP_BY_EMAIL: "users.lookupByEmail",
  CHAT_POST_MESSAGE: "chat.postMessage",
  CHAT_UPDATE: "chat.update",
  CHAT_GET_PERMALINK: "chat.getPermalink",
  CONVERSATIONS_REPLIES: "conversations.replies",
  CONVERSATIONS_HISTORY: "conversations.history",
  USERS_INFO: "users.info",
  CONVERSATIONS_LIST: "conversations.list",
  CONVERSATIONS_INFO: "conversations.info",
  CONVERSATIONS_JOIN: "conversations.join",
  CONVERSATIONS_LEAVE: "conversations.leave",
  CONVERSATIONS_OPEN: "conversations.open",
  REACTIONS_ADD: "reactions.add",
  REACTIONS_REMOVE: "reactions.remove",
  FILES_GET_UPLOAD_URL_EXTERNAL: "files.getUploadURLExternal",
  FILES_COMPLETE_UPLOAD_EXTERNAL: "files.completeUploadExternal",
} as const;

type SlackMethod = (typeof SLACK_METHOD)[keyof typeof SLACK_METHOD];

/** Slack's error code for an email that matches no member of the team. */
const SLACK_USERS_NOT_FOUND = "users_not_found";

/** Slack's error code as a log line may keep it: a short slug, and nothing shaped like a sentence or a token. */
const SLACK_CODE_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;

/** One Block Kit block, as Slack's own docs spell it. */
export type SlackBlock = WireRecord;

/** Who a new message shows as written by, in the bot's place: a Manager's name and the address of its face's picture. */
export interface SlackSender {
  readonly name: string;
  readonly iconUrl?: string;
}

/** What the bot writes: Block Kit blocks, the plain text Slack shows in a notification and wherever blocks are not drawn, and who a new message shows as written by, the bot where none is named. */
export interface SlackMessageContent {
  readonly text: string;
  readonly blocks: readonly SlackBlock[];
  readonly sender?: SlackSender;
}

/** A message the bot wrote, by the conversation it is in and its timestamp, which is what `update` names it by. */
export interface SlackMessage {
  readonly channel: string;
  readonly ts: string;
}

/** One message of a Slack thread as the bot reads it: who wrote it, a member by user id or a bot, and its words. */
export interface SlackThreadMessage {
  readonly ts: string;
  readonly user?: string;
  readonly bot: boolean;
  readonly text: string;
}

/** One message as the bot reads it alone, with the thread it stands in: its own timestamp where it starts one or stands in none. */
export interface SlackThreadedMessage extends SlackThreadMessage {
  readonly threadTs: string;
}

/** A channel of the team as the bot sees it: its name, whether it is private, whether the bot is in it, and its topic, empty where none is set. */
export interface SlackChannel {
  readonly id: string;
  readonly name: string;
  readonly private: boolean;
  readonly member: boolean;
  readonly topic: string;
}

/** A file the bot shares in a thread: its file name, the title Slack shows it under where it is not the name, and its bytes. */
export interface SlackUpload {
  readonly name: string;
  readonly title?: string;
  readonly bytes: Uint8Array;
}

/** The Slack team the bot's token answers for, and the bot's own user in it where Slack said. */
interface SlackTeam {
  readonly id: string;
  readonly name: string;
  readonly botUserId?: string;
}

/** Why Slack answered nothing usable: the workspace holds no token, or Connect or Slack refused, keeping Slack's code where it is a slug. */
export class SlackBotFailure extends Data.TaggedError("SlackBotFailure")<{
  readonly method: SlackMethod;
  readonly code?: string;
}> {
  override get message(): string {
    return this.code === undefined
      ? `Slack could not be asked ${this.method}`
      : `Slack answered ${this.method} with ${this.code}`;
  }
}

/** Why a file's bytes did not move: its address was refused or no Slack file host's, or the bytes ran past their bound. */
class SlackFileFailure extends Data.TaggedError("SlackFileFailure") {
  override get message(): string {
    return "A Slack file's bytes could not be moved";
  }
}

/**
 * The bytes a file moves outside the Web API's form posts: sent to the
 * address Slack handed for its upload, or read from a file's private
 * address on the bot's token, as many as `maxBytes` at most.
 */
export interface SlackFileTransfer {
  readonly send: (url: string, bytes: Uint8Array) => Effect.Effect<void, SlackFileFailure>;
  readonly read: (url: string, maxBytes: number) => Effect.Effect<Uint8Array, SlackFileFailure>;
}

/**
 * One Web API call: the method, its arguments, and Slack's answer as JSON,
 * an answer Slack marked not ok refused by its code. It is made on the
 * bot's token, or on the token of a member's own Slack account where
 * `memberSubject` names the subject Connect holds that account under.
 */
export type SlackWebApi = (
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  memberSubject?: string,
) => Effect.Effect<unknown, SlackBotFailure>;

/** Our Slack bot for one workspace, on the token that workspace's install granted; one whose token is not held writes nothing. */
export interface SlackWorkspaceBot {
  /** Whether the workspace's bot token is held and opened; a bot without one writes nothing. */
  readonly connected: boolean;
  /** The team the workspace's bot token answers for, as `auth.test` says. */
  readonly team: Effect.Effect<SlackTeam, SlackBotFailure>;
  /** Writes to the member in the bot's own DM with them, under the message `threadTs` names there where given, where the workspace's bot is connected and their email matches someone in its team; nothing otherwise, or where anything failed. */
  readonly dm: (
    userId: string,
    content: SlackMessageContent,
    threadTs?: string,
  ) => Effect.Effect<Option.Option<SlackMessage>, never, DatabaseServices>;
  /** The member of the workspace a Slack user of its connected team is, by the id kept for them or through a Slack account a member connected themselves; nothing where neither finds one. */
  readonly memberOf: (
    teamId: string,
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;
  /** Rewrites a message the bot wrote; a failure is logged and answers nothing. */
  readonly update: (
    channel: string,
    ts: string,
    content: SlackMessageContent,
  ) => Effect.Effect<void>;
  /** Posts a new message in the conversation at its top level; nothing where it failed. */
  readonly post: (
    channel: string,
    content: SlackMessageContent,
  ) => Effect.Effect<Option.Option<SlackMessage>>;
  /** Replies in the thread under the message `threadTs` names; nothing where it failed. */
  readonly reply: (
    channel: string,
    threadTs: string,
    content: SlackMessageContent,
  ) => Effect.Effect<Option.Option<SlackMessage>>;
  /** The thread's messages, oldest first, as far as Slack's first page holds them; none where the read failed. */
  readonly threadMessages: (
    channel: string,
    threadTs: string,
  ) => Effect.Effect<readonly SlackThreadMessage[]>;
  /** The thread's messages, oldest first, at most `limit` of them; fails with Slack's code, `ratelimited` among them. */
  readonly readThread: (
    channel: string,
    threadTs: string,
    limit: number,
  ) => Effect.Effect<readonly SlackThreadMessage[], SlackBotFailure>;
  /** The conversation's latest top-level messages, oldest first, at most `limit` of them; fails with Slack's code, `ratelimited` among them. */
  readonly history: (
    channel: string,
    limit: number,
  ) => Effect.Effect<readonly SlackThreadMessage[], SlackBotFailure>;
  /** The member's Slack user id in the workspace's connected team, kept or looked up as `dm` finds it; nothing where none is known or anything failed. */
  readonly memberSlackId: (
    userId: string,
  ) => Effect.Effect<Option.Option<string>, never, DatabaseServices>;
  /** The name Slack shows for the user, their display name, else their real name, else their handle; nothing where the read failed. */
  readonly userName: (slackUserId: string) => Effect.Effect<Option.Option<string>>;
  /** The message at `ts`, with the thread it stands in; nothing where it is not found or the read failed. */
  readonly message: (
    channel: string,
    ts: string,
  ) => Effect.Effect<Option.Option<SlackThreadedMessage>>;
  /** The message's link in Slack; nothing where the read failed. */
  readonly permalink: (channel: string, ts: string) => Effect.Effect<Option.Option<string>>;
  /** The email Slack holds for the user; nothing where it holds none, or the read failed. */
  readonly userEmail: (slackUserId: string) => Effect.Effect<Option.Option<string>>;
  /** The channel's name, without its `#`; nothing where the read failed. */
  readonly channelName: (channel: string) => Effect.Effect<Option.Option<string>>;
  /** The team's public channels and the private ones the bot is in, archived ones left out, as far as Slack's first page holds them; nothing where the read failed. */
  readonly channels: Effect.Effect<Option.Option<readonly SlackChannel[]>>;
  /** Puts the bot in a public channel; false where Slack refused. */
  readonly join: (channel: string) => Effect.Effect<boolean>;
  /** Takes the bot out of a channel; false where Slack refused. */
  readonly leave: (channel: string) => Effect.Effect<boolean>;
  /** Reacts to a message with the emoji Slack names `emoji`, answering whether Slack took it; a failure is logged. */
  readonly react: (channel: string, ts: string, emoji: string) => Effect.Effect<boolean>;
  /** Takes the bot's reaction with the emoji Slack names `emoji` off a message, answering whether Slack took it; a failure, one the bot never added among them, is logged. */
  readonly unreact: (channel: string, ts: string, emoji: string) => Effect.Effect<boolean>;
  /** Shares the files in the thread under the message `threadTs` names, each sent apart; a file that failed is logged and left out. */
  readonly upload: (
    channel: string,
    threadTs: string,
    files: readonly SlackUpload[],
  ) => Effect.Effect<void>;
  /** A file a member shared, read from its private address up to `maxBytes`; nothing where the read failed or ran past them. */
  readonly download: (url: string, maxBytes: number) => Effect.Effect<Option.Option<Uint8Array>>;
}

/** Our Slack bot as this deployment holds it. */
export interface SlackBotService {
  /** Whether the deployment holds a key ring to open a workspace's bot token with; one that does not writes nothing. */
  readonly configured: boolean;
  /** The bot for the workspace, its token opened once for the handle; a workspace whose token is not held, or will not open, gets a bot that writes nothing. Note that the handle is for one piece of work, never kept. */
  readonly forWorkspace: (
    organizationId: string,
  ) => Effect.Effect<SlackWorkspaceBot, never, DatabaseServices>;
}

export class SlackBot extends Context.Service<SlackBot, SlackBotService>()("SlackBot") {}

/** `auth.test`'s answer, as far as it is read. */
const AuthTestSchema = Schema.Struct({
  team_id: Schema.String,
  team: Schema.String,
  user_id: Schema.optional(Schema.String),
});

/** `auth.test`'s answer on a member's own token, as far as it is read: who they are, and in which team. */
const MemberAuthSchema = Schema.Struct({ team_id: Schema.String, user_id: Schema.String });

/** `users.lookupByEmail`'s answer, as far as it is read. */
const LookupSchema = Schema.Struct({ user: Schema.Struct({ id: Schema.String }) });

/** `chat.postMessage`'s answer, as far as it is read. */
const PostedSchema = Schema.Struct({ channel: Schema.String, ts: Schema.String });

/** `conversations.open`'s answer, as far as it is read. */
const OpenedSchema = Schema.Struct({ channel: Schema.Struct({ id: Schema.String }) });

/** `conversations.replies`' answer, as far as it is read. */
const RepliesSchema = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({
      ts: Schema.String,
      thread_ts: Schema.optional(Schema.String),
      user: Schema.optional(Schema.String),
      bot_id: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
    }),
  ),
  response_metadata: Schema.optional(
    Schema.Struct({ next_cursor: Schema.optional(Schema.String) }),
  ),
});

/** `chat.getPermalink`'s answer, as far as it is read. */
const PermalinkSchema = Schema.Struct({ permalink: Schema.String });

/** `users.info`'s answer, as far as it is read. */
const UserInfoSchema = Schema.Struct({
  user: Schema.Struct({
    name: Schema.optional(Schema.String),
    real_name: Schema.optional(Schema.String),
    profile: Schema.optional(
      Schema.Struct({
        email: Schema.optional(Schema.String),
        display_name: Schema.optional(Schema.String),
        real_name: Schema.optional(Schema.String),
      }),
    ),
  }),
});

/** `conversations.list`'s answer, as far as it is read. */
const ChannelsSchema = Schema.Struct({
  channels: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      is_private: Schema.optional(Schema.Boolean),
      is_member: Schema.optional(Schema.Boolean),
      topic: Schema.optional(Schema.Struct({ value: Schema.optional(Schema.String) })),
    }),
  ),
});

/** `conversations.info`'s answer, as far as it is read. */
const ChannelInfoSchema = Schema.Struct({ channel: Schema.Struct({ name: Schema.String }) });

/** `files.getUploadURLExternal`'s answer, as far as it is read. */
const UploadUrlSchema = Schema.Struct({ upload_url: Schema.String, file_id: Schema.String });

/** The most channels read, Slack's own bound for one page; a team with more is read by its first page. */
const CHANNELS_READ = "1000";

/** The kinds of conversation the channel list reads. */
const CHANNEL_TYPES = "public_channel,private_channel";

/** The most of a thread's messages read; a thread longer than this is read by its first page. */
const THREAD_MESSAGES_READ = "200";

/** How many of a thread's messages one page of a paged read asks for, Slack's own bound, so most threads take one read. */
const THREAD_PAGE_READ = "1000";

/** How many messages a read of one message asks for: a reply and its thread's first message, which Slack names beside it. */
const SINGLE_MESSAGE_READ = "2";

/** The most pages a paged read of one thread takes before it answers what it has. */
const THREAD_PAGES_READ = 10;

/** The scope that lets a message show a sender's name and picture in the bot's place. */
const CUSTOMIZE_SCOPE = "chat:write.customize";

/** Any Web API answer: whether Slack did it, and its code where it did not. */
const AnswerSchema = Schema.Struct({ ok: Schema.Boolean, error: Schema.optional(Schema.String) });

/** A Slack code as a failure keeps it. */
function codeOf(code: string | undefined): string | undefined {
  return code !== undefined && SLACK_CODE_PATTERN.test(code) ? code : undefined;
}

/** The reader of an answer as the schema says, a shape not read refused. */
function readAnswer<A>(method: SlackMethod, schema: Schema.Codec<A, unknown>) {
  return flow(
    Schema.decodeUnknownEffect(schema),
    Effect.mapError(() => new SlackBotFailure({ method })),
  );
}

/** A message's arguments as the Web API takes them, its blocks as the JSON Slack reads them from. */
function contentArgs(content: SlackMessageContent) {
  return { text: content.text, blocks: JSON.stringify(content.blocks) } satisfies Record<
    string,
    string
  >;
}

/**
 * A new message's arguments: its content, with Slack's link and media
 * previews off, and its sender's name and picture where it names one and
 * the install `customizes` (`chat:write.customize`). Note that we turn the
 * previews off, because an agent's words name many pull requests, and a
 * preview of each buries the message itself.
 */
function postArgs(content: SlackMessageContent, customizes: boolean) {
  const sender = customizes ? content.sender : undefined;

  return {
    ...contentArgs(content),
    unfurl_links: "false",
    unfurl_media: "false",
    ...(sender === undefined ? undefined : { username: sender.name }),
    ...(sender?.iconUrl === undefined ? undefined : { icon_url: sender.iconUrl }),
  } satisfies Record<string, string>;
}

/** Messages as `conversations.replies` and `conversations.history` answer them, as the bot reads them. */
function threadMessagesOf(answer: typeof RepliesSchema.Type): readonly SlackThreadMessage[] {
  return answer.messages.map(
    (message): SlackThreadMessage => ({
      ts: message.ts,
      ...(message.user === undefined ? undefined : { user: message.user }),
      bot: message.bot_id !== undefined,
      text: message.text ?? "",
    }),
  );
}

/** The first of the names given that holds anything but space. */
function firstName(...names: readonly (string | undefined)[]): Option.Option<string> {
  return Option.fromNullishOr(names.find((name) => name !== undefined && name.trim() !== ""));
}

/** A call that succeeds or fails alike answered as whether it succeeded, a failure logged by its fixed line. */
function succeeded(what: string) {
  return <E extends { readonly message: string }>(effect: Effect.Effect<unknown, E>) =>
    effect.pipe(
      Effect.as(true),
      Effect.catch((cause) =>
        Effect.as(Effect.logWarning(`The Slack bot could not ${what}`, cause.message), false),
      ),
    );
}

/**
 * The thread's latest messages, at most `limit`, oldest first. Note that
 * Slack answers a thread oldest first, a page at a time, so the read pages
 * to its end by Slack's cursor and keeps the last; each page asks for as
 * many as Slack gives, so a thread takes as few reads as it can.
 */
const latestInThread = Effect.fnUntraced(function* (
  api: SlackWebApi,
  channel: string,
  threadTs: string,
  limit: number,
) {
  let kept: readonly SlackThreadMessage[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < THREAD_PAGES_READ; page += 1) {
    const answer = yield* api(SLACK_METHOD.CONVERSATIONS_REPLIES, {
      channel,
      ts: threadTs,
      limit: THREAD_PAGE_READ,
      ...(cursor === undefined ? undefined : { cursor }),
    }).pipe(Effect.flatMap(readAnswer(SLACK_METHOD.CONVERSATIONS_REPLIES, RepliesSchema)));

    kept = [...kept, ...threadMessagesOf(answer)].slice(-limit);
    cursor = answer.response_metadata?.next_cursor;

    if (cursor === undefined || cursor === "") break;
  }

  return kept;
});

/** Logs a failure by its fixed line, and answers nothing. */
function swallowed<A>(what: string) {
  return (cause: { readonly message: string }) =>
    Effect.as(
      Effect.logWarning(`The Slack bot could not ${what}`, cause.message),
      Option.none<A>(),
    );
}

/** The user id one of a member's own Slack accounts is in the team, as `auth.test` on its token says; nothing for an account in another team, or one whose token failed. */
function connectedSlackId(
  api: SlackWebApi,
  teamId: string,
  connectSubject: string,
): Effect.Effect<Option.Option<string>> {
  return api(SLACK_METHOD.AUTH_TEST, {}, connectSubject).pipe(
    Effect.flatMap((answer) => readAnswer(SLACK_METHOD.AUTH_TEST, MemberAuthSchema)(answer)),
    Effect.map((answer) =>
      answer.team_id === teamId ? Option.some(answer.user_id) : Option.none<string>(),
    ),
    Effect.catch(swallowed<string>("read a member's own Slack account")),
  );
}

/** The account's Slack user id in the team through the Slack accounts it connected itself, the first in the team taken; nothing where none is. */
const ownSlackId = Effect.fnUntraced(function* (api: SlackWebApi, teamId: string, userId: string) {
  const connections = yield* readIntegrationConnections(userId);

  for (const connection of connections) {
    if (connection.provider !== INTEGRATION_PROVIDER.SLACK) continue;

    if (connection.status !== INTEGRATION_ROW_STATUS.CONNECTED) continue;
    const found = yield* connectedSlackId(api, teamId, connection.connectSubject);

    if (Option.isSome(found)) return found;
  }

  return Option.none<string>();
});

/** The account's Slack user id in the bot's team by its email (`users.lookupByEmail`); nothing where it holds none or Slack finds no one. */
const emailSlackId = Effect.fnUntraced(function* (api: SlackWebApi, userId: string) {
  const email = (yield* readAccountPerson(userId))?.email;

  if (email === undefined) return Option.none<string>();

  return yield* api(SLACK_METHOD.USERS_LOOKUP_BY_EMAIL, { email }).pipe(
    Effect.flatMap((answer) =>
      readAnswer(SLACK_METHOD.USERS_LOOKUP_BY_EMAIL, LookupSchema)(answer),
    ),
    Effect.map((answer) => Option.some(answer.user.id)),
    Effect.catchIf(
      (failure) => failure.code === SLACK_USERS_NOT_FOUND,
      () => Effect.succeed(Option.none<string>()),
    ),
  );
});

/** The member's Slack user id in the team through the Slack accounts they connected themselves, the first in the team taken and kept; nothing where none is. */
const connectedMemberSlackId = Effect.fnUntraced(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  userId: string,
) {
  const found = yield* ownSlackId(api, teamId, userId);

  if (Option.isSome(found)) yield* recordSlackMemberLookup(organizationId, userId, found.value);

  return found;
});

/**
 * The member's Slack user id in the team: kept, or found through a Slack
 * account they connected themselves, or looked up by their email, and
 * kept; an email miss within its lifetime answers nothing. Note that a
 * kept miss still asks their own accounts, so a member who connects Slack
 * after a miss is found on the next write.
 */
const memberSlackId = Effect.fn("web/slackMemberId")(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  userId: string,
) {
  const kept = yield* slackMemberLookup(organizationId, userId);

  if (Option.isSome(kept) && kept.value.slackUserId !== null) {
    return Option.some(kept.value.slackUserId);
  }

  const connected = yield* connectedMemberSlackId(api, organizationId, teamId, userId);

  if (Option.isSome(connected)) return connected;

  if (Option.isSome(kept)) {
    const { lookedUpAt } = kept.value;

    const askedAgainAt = DateTime.addDuration(
      DateTime.fromDateUnsafe(lookedUpAt),
      SLACK_MEMBER_MISS_LIFETIME,
    );

    if (DateTime.isLessThan(yield* DateTime.now, askedAgainAt)) return Option.none<string>();
  }

  const found = yield* emailSlackId(api, userId);
  yield* recordSlackMemberLookup(organizationId, userId, Option.getOrNull(found));

  return found;
});

/**
 * The member a Slack user of the workspace's team is: the one kept under
 * that id, or else one found by asking Slack, through each Slack account a
 * member whose id is not kept connected themselves, who that account is in
 * the team; each member found so is kept, and the asking stops at the
 * Slack user sought.
 */
const memberOfSlackUser = Effect.fn("web/slackMemberOf")(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  slackUserId: string,
) {
  const kept = yield* slackMemberOf(organizationId, teamId, slackUserId);

  if (Option.isSome(kept)) return kept;
  const installation = yield* workspaceSlackInstallation(organizationId);

  if (Option.isNone(installation) || installation.value.teamId !== teamId) {
    return Option.none<string>();
  }

  const resolved = new Set<string>();

  for (const { userId, connectSubject } of yield* slackUnresolvedConnections(organizationId)) {
    if (resolved.has(userId)) continue;
    const found = yield* connectedSlackId(api, teamId, connectSubject);

    if (Option.isNone(found)) continue;
    resolved.add(userId);
    yield* recordSlackMemberLookup(organizationId, userId, found.value);

    if (found.value === slackUserId) return Option.some(userId);
  }

  return Option.none<string>();
});

/** The file's address from Slack, and its bytes sent there; its id where they arrived, nothing where either failed. */
function sentFile(
  api: SlackWebApi,
  files: SlackFileTransfer,
  file: SlackUpload,
): Effect.Effect<Option.Option<{ readonly id: string; readonly title: string }>> {
  return api(SLACK_METHOD.FILES_GET_UPLOAD_URL_EXTERNAL, {
    filename: file.name,
    length: String(file.bytes.byteLength),
  }).pipe(
    Effect.flatMap((answer) =>
      readAnswer(SLACK_METHOD.FILES_GET_UPLOAD_URL_EXTERNAL, UploadUrlSchema)(answer),
    ),
    Effect.tap((answer) => files.send(answer.upload_url, file.bytes)),
    Effect.map((answer) => Option.some({ id: answer.file_id, title: file.title ?? file.name })),
    Effect.catch(swallowed<{ readonly id: string; readonly title: string }>("upload a file")),
  );
}

/**
 * Each file sent to its own address, then those that arrived shared
 * together in the thread; nothing is shared where none arrived. Note that
 * they are sent one at a time, because each holds its bytes in memory.
 */
function uploadFiles(
  api: SlackWebApi,
  transfer: SlackFileTransfer,
  channel: string,
  threadTs: string,
  files: readonly SlackUpload[],
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const sent = (yield* Effect.forEach(files, (file) => sentFile(api, transfer, file))).flatMap(
      (one) => (Option.isSome(one) ? [one.value] : []),
    );

    if (sent.length === 0) return;
    yield* api(SLACK_METHOD.FILES_COMPLETE_UPLOAD_EXTERNAL, {
      files: JSON.stringify(sent),
      channel_id: channel,
      thread_ts: threadTs,
    }).pipe(Effect.catch(swallowed<unknown>("share uploaded files")));
  });
}

/**
 * The workspace's bot over one Web API on its token and the file transfer
 * beside it, or over none where its token is not held; a bot handed no
 * transfer moves no file, and one whose install was granted no
 * `chat:write.customize` posts every message as itself.
 */
function slackWorkspaceBotOver(
  organizationId: string,
  api: SlackWebApi | undefined,
  transfer?: SlackFileTransfer,
  customizes = true,
): SlackWorkspaceBot {
  if (api === undefined) {
    return {
      connected: false,
      team: Effect.fail(new SlackBotFailure({ method: SLACK_METHOD.AUTH_TEST })),
      dm: () => Effect.succeedNone,
      memberOf: (teamId, slackUserId) => slackMemberOf(organizationId, teamId, slackUserId),
      update: () => Effect.void,
      post: () => Effect.succeedNone,
      reply: () => Effect.succeedNone,
      threadMessages: () => Effect.succeed([]),
      readThread: () =>
        Effect.fail(new SlackBotFailure({ method: SLACK_METHOD.CONVERSATIONS_REPLIES })),
      history: () =>
        Effect.fail(new SlackBotFailure({ method: SLACK_METHOD.CONVERSATIONS_HISTORY })),
      memberSlackId: () => Effect.succeedNone,
      userName: () => Effect.succeedNone,
      message: () => Effect.succeedNone,
      permalink: () => Effect.succeedNone,
      userEmail: () => Effect.succeedNone,
      channelName: () => Effect.succeedNone,
      channels: Effect.succeedNone,
      join: () => Effect.succeed(false),
      leave: () => Effect.succeed(false),
      react: () => Effect.succeed(false),
      unreact: () => Effect.succeed(false),
      upload: () => Effect.void,
      download: () => Effect.succeedNone,
    };
  }

  return {
    connected: true,
    team: api(SLACK_METHOD.AUTH_TEST, {}).pipe(
      Effect.flatMap((answer) => readAnswer(SLACK_METHOD.AUTH_TEST, AuthTestSchema)(answer)),
      Effect.map(
        (answer): SlackTeam => ({
          id: answer.team_id,
          name: answer.team,
          ...(answer.user_id === undefined ? undefined : { botUserId: answer.user_id }),
        }),
      ),
    ),
    dm: (userId, content, threadTs) =>
      Effect.gen(function* () {
        const installation = yield* workspaceSlackInstallation(organizationId);

        if (Option.isNone(installation)) return Option.none<SlackMessage>();

        const slackId = yield* memberSlackId(
          api,
          organizationId,
          installation.value.teamId,
          userId,
        );

        if (Option.isNone(slackId)) return Option.none<SlackMessage>();

        // Note that we open the DM rather than posting to the user id, because Slack posts a message
        // to a user id that carries its own name and picture in their Slackbot conversation.
        const opened = yield* api(SLACK_METHOD.CONVERSATIONS_OPEN, { users: slackId.value }).pipe(
          Effect.flatMap(readAnswer(SLACK_METHOD.CONVERSATIONS_OPEN, OpenedSchema)),
        );

        const posted = yield* api(SLACK_METHOD.CHAT_POST_MESSAGE, {
          channel: opened.channel.id,
          ...(threadTs === undefined ? undefined : { thread_ts: threadTs }),
          ...postArgs(content, customizes),
        });

        const message = yield* readAnswer(SLACK_METHOD.CHAT_POST_MESSAGE, PostedSchema)(posted);

        return Option.some<SlackMessage>({ channel: message.channel, ts: message.ts });
      }).pipe(Effect.catch(swallowed<SlackMessage>("write to a member"))),
    memberOf: (teamId, slackUserId) => memberOfSlackUser(api, organizationId, teamId, slackUserId),
    update: (channel, ts, content) =>
      api(SLACK_METHOD.CHAT_UPDATE, { channel, ts, ...contentArgs(content) }).pipe(
        Effect.asVoid,
        Effect.catch(swallowed<void>("update a message")),
        Effect.asVoid,
      ),
    post: (channel, content) =>
      api(SLACK_METHOD.CHAT_POST_MESSAGE, { channel, ...postArgs(content, customizes) }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CHAT_POST_MESSAGE, PostedSchema)(answer),
        ),
        Effect.map((message) =>
          Option.some<SlackMessage>({ channel: message.channel, ts: message.ts }),
        ),
        Effect.catch(swallowed<SlackMessage>("post a message")),
      ),
    reply: (channel, threadTs, content) =>
      api(SLACK_METHOD.CHAT_POST_MESSAGE, {
        channel,
        thread_ts: threadTs,
        ...postArgs(content, customizes),
      }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CHAT_POST_MESSAGE, PostedSchema)(answer),
        ),
        Effect.map((message) =>
          Option.some<SlackMessage>({ channel: message.channel, ts: message.ts }),
        ),
        Effect.catch(swallowed<SlackMessage>("reply in a thread")),
      ),
    threadMessages: (channel, threadTs) =>
      api(SLACK_METHOD.CONVERSATIONS_REPLIES, {
        channel,
        ts: threadTs,
        limit: THREAD_MESSAGES_READ,
      }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CONVERSATIONS_REPLIES, RepliesSchema)(answer),
        ),
        Effect.map(threadMessagesOf),
        Effect.catch((cause) =>
          Effect.as(Effect.logWarning("The Slack bot could not read a thread", cause.message), []),
        ),
      ),
    readThread: (channel, threadTs, limit) => latestInThread(api, channel, threadTs, limit),
    history: (channel, limit) =>
      api(SLACK_METHOD.CONVERSATIONS_HISTORY, { channel, limit: String(limit) }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CONVERSATIONS_HISTORY, RepliesSchema)(answer),
        ),
        // Note that Slack answers a channel's history newest first, so it is turned to read in order.
        Effect.map((answer) => threadMessagesOf(answer).slice(0, limit).toReversed()),
      ),
    memberSlackId: (userId) =>
      Effect.gen(function* () {
        const installation = yield* workspaceSlackInstallation(organizationId);

        if (Option.isNone(installation)) return Option.none<string>();

        return yield* memberSlackId(api, organizationId, installation.value.teamId, userId);
      }).pipe(Effect.catch(swallowed<string>("find a member's Slack id"))),
    userName: (slackUserId) =>
      api(SLACK_METHOD.USERS_INFO, { user: slackUserId }).pipe(
        Effect.flatMap((answer) => readAnswer(SLACK_METHOD.USERS_INFO, UserInfoSchema)(answer)),
        Effect.map(({ user }) =>
          firstName(user.profile?.display_name, user.profile?.real_name, user.real_name, user.name),
        ),
        Effect.catch(swallowed<string>("read a member's name")),
      ),
    message: (channel, ts) =>
      // Note that a reply's read names its thread's first message too, so the message is found by its own timestamp.
      api(SLACK_METHOD.CONVERSATIONS_REPLIES, {
        channel,
        ts,
        oldest: ts,
        latest: ts,
        inclusive: "true",
        limit: SINGLE_MESSAGE_READ,
      }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CONVERSATIONS_REPLIES, RepliesSchema)(answer),
        ),
        Effect.map((answer) => {
          const found = answer.messages.find((each) => each.ts === ts);

          if (found === undefined) return Option.none<SlackThreadedMessage>();

          return Option.some<SlackThreadedMessage>({
            ts: found.ts,
            ...(found.user === undefined ? undefined : { user: found.user }),
            bot: found.bot_id !== undefined,
            text: found.text ?? "",
            threadTs: found.thread_ts ?? found.ts,
          });
        }),
        Effect.catch(swallowed<SlackThreadedMessage>("read a message")),
      ),
    permalink: (channel, ts) =>
      api(SLACK_METHOD.CHAT_GET_PERMALINK, { channel, message_ts: ts }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CHAT_GET_PERMALINK, PermalinkSchema)(answer),
        ),
        Effect.map((answer) => Option.some(answer.permalink)),
        Effect.catch(swallowed<string>("read a message's link")),
      ),
    userEmail: (slackUserId) =>
      api(SLACK_METHOD.USERS_INFO, { user: slackUserId }).pipe(
        Effect.flatMap((answer) => readAnswer(SLACK_METHOD.USERS_INFO, UserInfoSchema)(answer)),
        Effect.map((answer) => Option.fromNullishOr(answer.user.profile?.email)),
        Effect.catch(swallowed<string>("read a member's email")),
      ),
    channelName: (channel) =>
      api(SLACK_METHOD.CONVERSATIONS_INFO, { channel }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CONVERSATIONS_INFO, ChannelInfoSchema)(answer),
        ),
        Effect.map((answer) => Option.some(answer.channel.name)),
        Effect.catch(swallowed<string>("read a channel's name")),
      ),
    channels: api(SLACK_METHOD.CONVERSATIONS_LIST, {
      types: CHANNEL_TYPES,
      exclude_archived: "true",
      limit: CHANNELS_READ,
    }).pipe(
      Effect.flatMap((answer) =>
        readAnswer(SLACK_METHOD.CONVERSATIONS_LIST, ChannelsSchema)(answer),
      ),
      Effect.map((answer) =>
        Option.some(
          answer.channels.map(
            (channel): SlackChannel => ({
              id: channel.id,
              name: channel.name,
              private: channel.is_private === true,
              member: channel.is_member === true,
              topic: channel.topic?.value ?? "",
            }),
          ),
        ),
      ),
      Effect.catch(swallowed<readonly SlackChannel[]>("read the team's channels")),
    ),
    join: (channel) =>
      api(SLACK_METHOD.CONVERSATIONS_JOIN, { channel }).pipe(
        Effect.as(true),
        Effect.catch((cause) =>
          Effect.as(
            Effect.logWarning("The Slack bot could not join a channel", cause.message),
            false,
          ),
        ),
      ),
    leave: (channel) =>
      api(SLACK_METHOD.CONVERSATIONS_LEAVE, { channel }).pipe(
        Effect.as(true),
        Effect.catch((cause) =>
          Effect.as(
            Effect.logWarning("The Slack bot could not leave a channel", cause.message),
            false,
          ),
        ),
      ),
    react: (channel, ts, emoji) =>
      succeeded("react to a message")(
        api(SLACK_METHOD.REACTIONS_ADD, { channel, timestamp: ts, name: emoji }),
      ),
    unreact: (channel, ts, emoji) =>
      succeeded("take a reaction off a message")(
        api(SLACK_METHOD.REACTIONS_REMOVE, { channel, timestamp: ts, name: emoji }),
      ),
    upload: (channel, threadTs, files) =>
      transfer === undefined || files.length === 0
        ? Effect.void
        : uploadFiles(api, transfer, channel, threadTs, files),
    download: (url, maxBytes) =>
      transfer === undefined
        ? Effect.succeedNone
        : transfer
            .read(url, maxBytes)
            .pipe(
              Effect.map(Option.some),
              Effect.catch(swallowed<Uint8Array>("read a shared file")),
            ),
  };
}

/**
 * Whether this deployment holds the bot as Settings offers it: the key ring
 * a workspace's token is opened with, and our Slack app, whose install
 * grants that token; one without either connects nothing.
 */
export const slackBotConfigured: Effect.Effect<boolean, never, SlackBot | SlackApp> = Effect.gen(
  function* () {
    if (!(yield* SlackBot).configured) return false;

    return Result.isSuccess(yield* Effect.result((yield* SlackApp).settings));
  },
);

/** The bot over one Web API every workspace's calls are made on, and the file transfer beside it, or over none, where no workspace's token is held. */
export function slackBotOver(
  api: SlackWebApi | undefined,
  transfer?: SlackFileTransfer,
): SlackBotService {
  return {
    configured: api !== undefined,
    forWorkspace: (organizationId) =>
      Effect.succeed(slackWorkspaceBotOver(organizationId, api, transfer)),
  };
}

/** The token a call is made on: the workspace's bot token, or a member's own Slack account's from the connector members connect Slack through. */
function tokenFor(
  method: SlackMethod,
  token: Redacted.Redacted<string>,
  members: ConnectorService,
  memberSubject: string | undefined,
): Effect.Effect<string, SlackBotFailure> {
  if (memberSubject === undefined) return Effect.succeed(Redacted.value(token));

  return members.token(memberSubject, { fresh: false }).pipe(
    Effect.map((issued) => Redacted.value(issued.token)),
    Effect.mapError(() => new SlackBotFailure({ method })),
  );
}

/** The Web API on the workspace's bot token, or a member's own from Connect, each call a form post as Slack's docs take every method. */
function slackWebApi(
  token: Redacted.Redacted<string>,
  members: ConnectorService,
  client: HttpClient.HttpClient,
): SlackWebApi {
  return (method, args, memberSubject) =>
    Effect.gen(function* () {
      const bearer = yield* tokenFor(method, token, members, memberSubject);

      const request = HttpClientRequest.post(`${SLACK_API_ORIGIN}/api/${method}`).pipe(
        HttpClientRequest.bearerToken(bearer),
        HttpClientRequest.acceptJson,
        HttpClientRequest.bodyUrlParams(args),
      );

      const answer = yield* client.execute(request).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)),
        Effect.scoped,
        Effect.mapError(() => new SlackBotFailure({ method })),
      );

      const said = yield* readAnswer(method, AnswerSchema)(answer);

      if (!said.ok) {
        const code = codeOf(said.error);

        return yield* Effect.fail(
          new SlackBotFailure(code === undefined ? { method } : { method, code }),
        );
      }

      return answer;
    });
}

/** The host Slack serves a file's private address from, the one the bot's token is ever sent to outside the Web API. */
const SLACK_FILE_HOST = "files.slack.com";

/** Whether an address is https on the host given, and none other. */
function isHttpsOn(url: string, host: string | undefined): boolean {
  const parsed = URL.parse(url);

  return (
    parsed !== null &&
    parsed.protocol === "https:" &&
    (host === undefined || parsed.hostname === host)
  );
}

/**
 * A file's bytes moved over HTTP: sent as the upload address takes them, a
 * raw body, on no token, since the address is itself the grant; and read
 * on the bot's token from Slack's file host alone, refused past the bound
 * by the length it states and again by the bytes that came.
 */
function slackFileTransfer(
  token: Redacted.Redacted<string>,
  client: HttpClient.HttpClient,
): SlackFileTransfer {
  const failed = () => new SlackFileFailure();

  return {
    send: (url, bytes) =>
      Effect.gen(function* () {
        if (!isHttpsOn(url, undefined)) return yield* Effect.fail(failed());

        const request = HttpClientRequest.post(url).pipe(
          HttpClientRequest.bodyUint8Array(bytes, "application/octet-stream"),
        );

        yield* client
          .execute(request)
          .pipe(
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.scoped,
            Effect.mapError(failed),
          );
      }),
    read: (url, maxBytes) =>
      Effect.gen(function* () {
        if (!isHttpsOn(url, SLACK_FILE_HOST)) return yield* Effect.fail(failed());
        const request = HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(token));

        const bytes = yield* Effect.gen(function* () {
          const response = yield* HttpClientResponse.filterStatusOk(yield* client.execute(request));

          if (Number(response.headers["content-length"] ?? 0) > maxBytes) {
            return yield* Effect.fail(failed());
          }

          return yield* response.arrayBuffer;
        }).pipe(Effect.scoped, Effect.mapError(failed));

        if (bytes.byteLength > maxBytes) return yield* Effect.fail(failed());

        return new Uint8Array(bytes);
      }),
  };
}

/** The deployment's key ring, or none where it holds none it can parse, which is logged by the shape that is wrong and never a value. */
const deploymentKeyRing = Effect.gen(function* () {
  const configured = yield* Config.option(
    Config.Redacted(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS),
  );

  if (Option.isNone(configured)) return Option.none<KeyRing>();
  const ring = parseKeyRing(configured.value);

  if (Result.isSuccess(ring)) return Option.some(ring.success);
  yield* Effect.logError(
    `The Slack bot cannot read the provider key encryption keys: ${ring.failure}`,
  );

  return Option.none<KeyRing>();
});

/**
 * The bot as this deployment's environment configures it, read as the
 * services are built: each workspace's own token, opened with the
 * deployment's key ring, or no bot where it holds none. A token that the
 * store cannot read is logged by its kind alone and writes nothing.
 */
export const slackBotFromEnvironment: Layer.Layer<
  SlackBot,
  Config.ConfigError,
  HttpClient.HttpClient | IntegrationConnect
> = Layer.effect(
  SlackBot,
  Effect.gen(function* () {
    const ring = yield* deploymentKeyRing;

    if (Option.isNone(ring)) return slackBotOver(undefined);
    const members = (yield* IntegrationConnect)[INTEGRATION_PROVIDER.SLACK];
    const client = yield* HttpClient.HttpClient;

    return {
      configured: true,
      forWorkspace: (organizationId) =>
        openSlackBot(ring.value, organizationId).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning("The Slack bot could not read a workspace's token", failure._tag),
              Option.none(),
            ),
          ),
          Effect.map((opened) =>
            Option.match(opened, {
              onNone: () => slackWorkspaceBotOver(organizationId, undefined),
              onSome: ({ token, scopes }) =>
                slackWorkspaceBotOver(
                  organizationId,
                  slackWebApi(token, members, client),
                  slackFileTransfer(token, client),
                  scopes.includes(CUSTOMIZE_SCOPE),
                ),
            }),
          ),
        ),
    };
  }),
);
