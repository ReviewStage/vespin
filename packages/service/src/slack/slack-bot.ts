import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type KeyRing,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  heldSlackMemberToken,
  lockSlackMemberAs,
  openSlackBot,
  recordSlackMemberLookup,
  slackIdFreeFor,
  slackMemberLookup,
  slackMemberOf,
  slackUnresolvedConnections,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { slackManagerAppOfAgent } from "@repo/database/models/slack-manager-app-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import {
  SLACK_MANAGER_APP_STATE,
  SLACK_THREAD_ORIGIN,
  type SlackThreadOrigin,
} from "@repo/database/storage-vocabulary";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { failureKind } from "@repo/runtime/effect";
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
  type Redacted,
  Result,
  Schedule,
  Schema,
  type Scope,
  Stream,
} from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { readAccountPerson } from "../accounts/account-person.js";
import { onPrivateSide } from "../agents/answer-reach.js";
import { type ConnectorService, IntegrationConnect } from "../integrations/integration-connect.js";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import { BlobStore, logBlobStoreFailure } from "../storage/blob-store.js";
import { SlackApp } from "./slack-app.js";
import { managerFaceUrl, type SlackSender, slackSenderOf } from "./slack-sender.js";
import {
  SLACK_CALL_AUTH,
  SLACK_METHOD,
  type SlackCallFailure,
  type SlackMethod,
  slackCall,
} from "./slack-web-api.js";

const SLACK_MEMBER_MISS_LIFETIME = Duration.days(1);

const SLACK_USERS_NOT_FOUND = "users_not_found";

const SLACK_REACTION_ERROR = {
  ALREADY_REACTED: "already_reacted",
  NO_REACTION: "no_reaction",
  MISSING_SCOPE: "missing_scope",
} as const;

const SLACK_REVOKED_CODES: ReadonlySet<string> = new Set([
  "token_revoked",
  "token_expired",
  "invalid_auth",
  "not_authed",
  "account_inactive",
]);

const SLACK_REFUSED_CODES: ReadonlySet<string> = new Set([
  "not_in_channel",
  "channel_not_found",
  "is_archived",
  "missing_scope",
  "restricted_action",
  "cant_update_message",
  "message_not_found",
]);

export const SLACK_MEMBER_REFUSAL = {
  REVOKED: "revoked",
  REFUSED: "refused",
  UNANSWERED: "unanswered",
} as const;

type SlackMemberRefusalReason = (typeof SLACK_MEMBER_REFUSAL)[keyof typeof SLACK_MEMBER_REFUSAL];

export class SlackMemberRefusal extends Data.TaggedError("SlackMemberRefusal")<{
  readonly reason: SlackMemberRefusalReason;
  readonly code?: string;
}> {
  override get message(): string {
    return `Slack did not take a member's own words: ${this.reason}${this.code === undefined ? "" : ` (${this.code})`}`;
  }
}

export type SlackBlock = WireRecord;

export interface SlackMessageContent {
  readonly text: string;
  readonly blocks: readonly SlackBlock[];
  readonly sender?: SlackSender;
  readonly files?: readonly SlackUpload[];
  readonly withUnsent?: (
    unsent: readonly SlackUpload[],
  ) => Pick<SlackMessageContent, "text" | "blocks">;
}

export interface SlackMessage {
  readonly channel: string;
  readonly ts: string;
}

export interface SlackThreadMessage {
  readonly ts: string;
  readonly user?: string;
  readonly bot: boolean;
  readonly text: string;
}

interface SlackThreadedMessage extends SlackThreadMessage {
  readonly threadTs: string;
}

export interface SlackChannel {
  readonly id: string;
  readonly name: string;
  readonly private: boolean;
  readonly member: boolean;
  readonly topic: string;
}

interface SlackStoredFile {
  readonly blobKey: string;
  readonly byteCount: number;
}

export type SlackUpload = { readonly name: string; readonly title?: string } & (
  | { readonly bytes: Uint8Array }
  | { readonly stored: SlackStoredFile }
);

export interface SlackFileBody {
  readonly stream: ReadableStream<Uint8Array>;
  readonly byteCount: number;
}

interface SlackTeam {
  readonly id: string;
  readonly name: string;
  readonly botUserId?: string;
}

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

export class SlackFileFailure extends Data.TaggedError("SlackFileFailure") {
  override get message(): string {
    return "A Slack file's bytes could not be moved";
  }
}

export type SlackSendFailure = SlackBotFailure | SlackShareUnread | SlackFileFailure;

class SlackShareUnread extends Data.TaggedError("SlackShareUnread") {
  override get message(): string {
    return "Slack has not shown where a file was shared yet";
  }
}

export function slackFailureWords(failure: SlackSendFailure | StoreFailure): string {
  return failure instanceof SlackBotFailure ||
    failure instanceof SlackShareUnread ||
    failure instanceof SlackFileFailure
    ? failure.message
    : failureKind(failure);
}

export interface SlackFileTransfer {
  readonly send: (url: string, body: SlackFileBody) => Effect.Effect<void, SlackFileFailure>;
  readonly read: (url: string, maxBytes: number) => Effect.Effect<Uint8Array, SlackFileFailure>;
  readonly open: (
    url: string,
    maxBytes: number,
  ) => Effect.Effect<SlackFileBody, SlackFileFailure, Scope.Scope>;
}

export type SlackWebApi = (
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  memberSubject?: string,
) => Effect.Effect<unknown, SlackBotFailure>;

export interface SlackWorkspaceBot {
  readonly connected: boolean;
  readonly team: Effect.Effect<SlackTeam, SlackBotFailure>;
  readonly dm: (
    userId: string,
    content: SlackMessageContent,
    threadTs?: string,
  ) => Effect.Effect<
    Option.Option<SlackMessage>,
    SlackSendFailure | StoreFailure,
    DatabaseServices
  >;
  readonly memberOf: (
    teamId: string,
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;
  readonly update: (
    channel: string,
    ts: string,
    content: SlackMessageContent,
  ) => Effect.Effect<boolean>;
  readonly post: (
    channel: string,
    content: SlackMessageContent,
  ) => Effect.Effect<Option.Option<SlackMessage>, SlackSendFailure>;
  readonly reply: (
    channel: string,
    threadTs: string,
    content: SlackMessageContent,
  ) => Effect.Effect<Option.Option<SlackMessage>, SlackSendFailure>;
  readonly threadMessages: (
    channel: string,
    threadTs: string,
  ) => Effect.Effect<readonly SlackThreadMessage[]>;
  readonly readThread: (
    channel: string,
    threadTs: string,
    limit: number,
  ) => Effect.Effect<readonly SlackThreadMessage[], SlackBotFailure>;
  readonly history: (
    channel: string,
    limit: number,
  ) => Effect.Effect<readonly SlackThreadMessage[], SlackBotFailure>;
  readonly memberSlackId: (
    userId: string,
  ) => Effect.Effect<Option.Option<string>, SlackBotFailure | StoreFailure, DatabaseServices>;
  readonly userName: (slackUserId: string) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly userCard: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<SlackTeammate>, SlackBotFailure>;
  readonly message: (
    channel: string,
    ts: string,
  ) => Effect.Effect<Option.Option<SlackThreadedMessage>, SlackBotFailure>;
  readonly permalink: (
    channel: string,
    ts: string,
  ) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly userEmail: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly teammate: (
    slackUserId: string,
    teamId: string,
  ) => Effect.Effect<Option.Option<SlackTeammate>, SlackBotFailure>;
  readonly channelName: (channel: string) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly usergroupHandles: Effect.Effect<ReadonlyMap<string, string>, SlackBotFailure>;
  readonly channels: Effect.Effect<Option.Option<readonly SlackChannel[]>, SlackBotFailure>;
  readonly join: (channel: string) => Effect.Effect<boolean>;
  readonly leave: (channel: string) => Effect.Effect<boolean>;
  readonly react: (channel: string, ts: string, emoji: string) => Effect.Effect<boolean>;
  readonly unreact: (channel: string, ts: string, emoji: string) => Effect.Effect<boolean>;
  readonly whisper: (
    channel: string,
    user: string,
    threadTs: string | undefined,
    text: string,
  ) => Effect.Effect<boolean>;
  readonly download: (
    url: string,
    maxBytes: number,
  ) => Effect.Effect<Option.Option<Uint8Array>, SlackFileFailure>;
  readonly downloadInto: <A, E>(
    url: string,
    maxBytes: number,
    into: (body: SlackFileBody) => Effect.Effect<A, E>,
  ) => Effect.Effect<Option.Option<A>, E | SlackFileFailure>;
}

export interface SlackTeammate {
  readonly name: string;
  readonly avatar?: string;
}

export interface SlackAgentBot extends SlackWorkspaceBot {
  readonly managerApp: boolean;
}

interface SlackMemberVoice {
  readonly grant: string | undefined;
  readonly slackUserId: string;
  readonly reply: (
    channel: string,
    threadTs: string,
    content: SlackMessageContent,
  ) => Effect.Effect<SlackMessage, SlackMemberRefusal>;
  readonly update: (
    channel: string,
    ts: string,
    content: SlackMessageContent,
  ) => Effect.Effect<void, SlackMemberRefusal>;
  readonly react: (
    channel: string,
    ts: string,
    emoji: string,
    reacted: boolean,
  ) => Effect.Effect<void, SlackMemberRefusal>;
}

export interface SlackMemberCalls {
  readonly ring: KeyRing;
  readonly api: (token: Redacted.Redacted<string>) => SlackWebApi;
}

export interface SlackBotService {
  readonly configured: boolean;
  readonly memberVoice: (
    organizationId: string,
    userId: string,
  ) => Effect.Effect<Option.Option<SlackMemberVoice>, StoreFailure, DatabaseServices>;
  readonly voiceBorrowable: (
    organizationId: string,
    userId: string,
  ) => Effect.Effect<boolean, StoreFailure, DatabaseServices>;
  readonly forWorkspace: (
    organizationId: string,
  ) => Effect.Effect<SlackWorkspaceBot, never, DatabaseServices>;
  readonly forAgent: (agent: Agent) => Effect.Effect<SlackAgentBot, StoreFailure, DatabaseServices>;
}

export class SlackBot extends Context.Service<SlackBot, SlackBotService>()("SlackBot") {}

const AuthTestSchema = Schema.Struct({
  team_id: Schema.String,
  team: Schema.String,
  user_id: Schema.optional(Schema.String),
});

const MemberAuthSchema = Schema.Struct({ team_id: Schema.String, user_id: Schema.String });

const LookupSchema = Schema.Struct({ user: Schema.Struct({ id: Schema.String }) });

const PostedSchema = Schema.Struct({ channel: Schema.String, ts: Schema.String });

const OpenedSchema = Schema.Struct({ channel: Schema.Struct({ id: Schema.String }) });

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

const PermalinkSchema = Schema.Struct({ permalink: Schema.String });

const UserInfoSchema = Schema.Struct({
  user: Schema.Struct({
    name: Schema.optional(Schema.String),
    real_name: Schema.optional(Schema.String),
    team_id: Schema.optional(Schema.String),
    deleted: Schema.optional(Schema.Boolean),
    is_bot: Schema.optional(Schema.Boolean),
    is_app_user: Schema.optional(Schema.Boolean),
    is_restricted: Schema.optional(Schema.Boolean),
    is_ultra_restricted: Schema.optional(Schema.Boolean),
    is_stranger: Schema.optional(Schema.Boolean),
    profile: Schema.optional(
      Schema.Struct({
        email: Schema.optional(Schema.String),
        display_name: Schema.optional(Schema.String),
        real_name: Schema.optional(Schema.String),
        image_192: Schema.optional(Schema.String),
        image_72: Schema.optional(Schema.String),
      }),
    ),
  }),
});

type SlackUserInfo = (typeof UserInfoSchema.Type)["user"];

function fullMemberOf(user: SlackUserInfo, teamId: string): boolean {
  return (
    user.team_id === teamId &&
    user.deleted !== true &&
    user.is_bot !== true &&
    user.is_app_user !== true &&
    user.is_restricted !== true &&
    user.is_ultra_restricted !== true &&
    user.is_stranger !== true
  );
}

function cardOf(user: SlackUserInfo): Option.Option<SlackTeammate> {
  return Option.map(
    firstName(user.profile?.display_name, user.profile?.real_name, user.real_name, user.name),
    (name): SlackTeammate => {
      const avatar = user.profile?.image_192 ?? user.profile?.image_72;

      return avatar === undefined ? { name } : { name, avatar };
    },
  );
}

function teammateOf(user: SlackUserInfo, teamId: string): Option.Option<SlackTeammate> {
  return fullMemberOf(user, teamId) ? cardOf(user) : Option.none();
}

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

const ChannelInfoSchema = Schema.Struct({ channel: Schema.Struct({ name: Schema.String }) });

const UsergroupsSchema = Schema.Struct({
  usergroups: Schema.Array(Schema.Struct({ id: Schema.String, handle: Schema.String })),
});

const UploadUrlSchema = Schema.Struct({ upload_url: Schema.String, file_id: Schema.String });

const FileSharesSchema = Schema.Record(
  Schema.String,
  Schema.Array(Schema.Struct({ ts: Schema.String })),
);

const FileInfoSchema = Schema.Struct({
  file: Schema.Struct({
    shares: Schema.optional(
      Schema.Struct({
        public: Schema.optional(FileSharesSchema),
        private: Schema.optional(FileSharesSchema),
      }),
    ),
  }),
});

const SHARE_READ = {
  SPACED: Duration.millis(500),
  TIMES: 10,
} as const;

const CHANNELS_READ = "1000";

const CHANNEL_TYPES = "public_channel,private_channel";

const THREAD_PAGE_READ = "1000";

const SINGLE_MESSAGE_READ = "2";

const THREAD_PAGES_READ = 10;

const CUSTOMIZE_SCOPE = "chat:write.customize";

function readAnswer<A>(method: SlackMethod, schema: Schema.Codec<A, unknown>) {
  return flow(
    Schema.decodeUnknownEffect(schema),
    Effect.mapError(() => new SlackBotFailure({ method })),
  );
}

function contentArgs(content: SlackMessageContent) {
  return { text: content.text, blocks: JSON.stringify(content.blocks) } satisfies Record<
    string,
    string
  >;
}

function voiceArgs(content: SlackMessageContent, customizes: boolean, ownFace?: string) {
  const sender = customizes && ownFace === undefined ? content.sender : undefined;

  return {
    ...(sender === undefined ? undefined : { username: sender.name }),
    ...(sender?.iconUrl === undefined ? undefined : { icon_url: sender.iconUrl }),
    ...(ownFace === undefined ? undefined : { icon_url: ownFace }),
  } satisfies Record<string, string>;
}

function postArgs(content: SlackMessageContent, customizes: boolean, ownFace?: string) {
  return {
    ...contentArgs(content),
    unfurl_links: "false",
    unfurl_media: "false",
    ...voiceArgs(content, customizes, ownFace),
  } satisfies Record<string, string>;
}

function shareArgs(content: SlackMessageContent, customizes: boolean, ownFace?: string) {
  return {
    ...(content.blocks.length === 0
      ? { initial_comment: content.text }
      : { blocks: JSON.stringify(content.blocks) }),
    ...voiceArgs(content, customizes, ownFace),
  } satisfies Record<string, string>;
}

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

function firstName(...names: readonly (string | undefined)[]): Option.Option<string> {
  return Option.fromNullishOr(names.find((name) => name !== undefined && name.trim() !== ""));
}

function succeeded(what: string) {
  return <E extends { readonly message: string }>(effect: Effect.Effect<unknown, E>) =>
    effect.pipe(
      Effect.as(true),
      Effect.catch((cause) =>
        Effect.as(Effect.logWarning(`The Slack bot could not ${what}`, cause.message), false),
      ),
    );
}

const latestInThread = Effect.fnUntraced(function* (
  api: SlackWebApi,
  channel: string,
  threadTs: string,
  limit: number,
) {
  let root: readonly SlackThreadMessage[] = [];
  let kept: readonly SlackThreadMessage[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < THREAD_PAGES_READ; page += 1) {
    const answer = yield* api(SLACK_METHOD.CONVERSATIONS_REPLIES, {
      channel,
      ts: threadTs,
      limit: THREAD_PAGE_READ,
      ...(cursor === undefined ? undefined : { cursor }),
    }).pipe(Effect.flatMap(readAnswer(SLACK_METHOD.CONVERSATIONS_REPLIES, RepliesSchema)));

    const messages = threadMessagesOf(answer);

    if (page === 0) root = messages.filter((message) => message.ts === threadTs);

    kept = [...kept, ...messages].slice(-limit);
    cursor = answer.response_metadata?.next_cursor;

    if (cursor === undefined || cursor === "") break;
  }

  return { root, latest: kept };
});

function connectedSlackId(
  api: SlackWebApi,
  teamId: string,
  connectSubject: string,
): Effect.Effect<Option.Option<string>, SlackBotFailure> {
  return api(SLACK_METHOD.AUTH_TEST, {}, connectSubject).pipe(
    Effect.flatMap((answer) => readAnswer(SLACK_METHOD.AUTH_TEST, MemberAuthSchema)(answer)),
    Effect.map((answer) =>
      answer.team_id === teamId ? Option.some(answer.user_id) : Option.none<string>(),
    ),
  );
}

function connectedSlackIdOrSkip(api: SlackWebApi, teamId: string, connectSubject: string) {
  return connectedSlackId(api, teamId, connectSubject).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning(
          "The Slack bot could not read a member's own Slack account, so it tries the next one",
          failure.message,
        ),
        Option.none<string>(),
      ),
    ),
  );
}

const ownSlackId = Effect.fnUntraced(function* (api: SlackWebApi, teamId: string, userId: string) {
  const connections = yield* readIntegrationConnections(userId);

  for (const connection of connections) {
    if (connection.provider !== INTEGRATION_PROVIDER.SLACK) continue;

    if (connection.status !== INTEGRATION_ROW_STATUS.CONNECTED) continue;
    const found = yield* connectedSlackIdOrSkip(api, teamId, connection.connectSubject);

    if (Option.isSome(found)) return found;
  }

  return Option.none<string>();
});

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
    const found = yield* connectedSlackIdOrSkip(api, teamId, connectSubject);

    if (Option.isNone(found)) continue;
    resolved.add(userId);
    yield* recordSlackMemberLookup(organizationId, userId, found.value);

    if (found.value === slackUserId) return Option.some(userId);
  }

  return Option.none<string>();
});

function byteCountOf(file: SlackUpload): number {
  return "bytes" in file ? file.bytes.byteLength : file.stored.byteCount;
}

function openedBody(file: SlackUpload): Effect.Effect<SlackFileBody, SlackFileFailure> {
  if ("bytes" in file) {
    const { bytes } = file;

    return Effect.sync(() => ({
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      byteCount: bytes.byteLength,
    }));
  }

  return Effect.gen(function* () {
    const store = yield* BlobStore;

    const found = yield* store.stream(file.stored.blobKey).pipe(
      Effect.tapError(logBlobStoreFailure),
      Effect.mapError(() => new SlackFileFailure()),
    );

    if (Option.isNone(found)) return yield* Effect.fail(new SlackFileFailure());

    if (found.value.size !== file.stored.byteCount) {
      yield* Effect.promise(() => found.value.stream.cancel().catch(() => undefined));

      return yield* Effect.fail(new SlackFileFailure());
    }

    return { stream: found.value.stream, byteCount: file.stored.byteCount };
  });
}

function bodySent(
  files: SlackFileTransfer,
  url: string,
  file: SlackUpload,
): Effect.Effect<void, SlackFileFailure> {
  return Effect.acquireUseRelease(
    openedBody(file),
    (body) => files.send(url, body),
    (body) => Effect.promise(() => body.stream.cancel().catch(() => undefined)),
  );
}

function sentFile(
  api: SlackWebApi,
  files: SlackFileTransfer,
  file: SlackUpload,
): Effect.Effect<{ readonly id: string; readonly title: string }, SlackSendFailure> {
  return api(SLACK_METHOD.FILES_GET_UPLOAD_URL_EXTERNAL, {
    filename: file.name,
    length: String(byteCountOf(file)),
  }).pipe(
    Effect.flatMap((answer) =>
      readAnswer(SLACK_METHOD.FILES_GET_UPLOAD_URL_EXTERNAL, UploadUrlSchema)(answer),
    ),
    Effect.tap((answer) => bodySent(files, answer.upload_url, file)),
    Effect.map((answer) => ({ id: answer.file_id, title: file.title ?? file.name })),
  );
}

interface SlackPlace {
  readonly channel: string;
  readonly threadTs: string | undefined;
}

interface SlackVoice {
  readonly customizes: boolean;
  readonly ownFace: string | undefined;
}

function threadArgs(place: SlackPlace) {
  return place.threadTs === undefined ? undefined : { thread_ts: place.threadTs };
}

function postedMessage(
  api: SlackWebApi,
  place: SlackPlace,
  content: SlackMessageContent,
  voice: SlackVoice,
): Effect.Effect<SlackMessage, SlackBotFailure> {
  return api(SLACK_METHOD.CHAT_POST_MESSAGE, {
    channel: place.channel,
    ...threadArgs(place),
    ...postArgs(content, voice.customizes, voice.ownFace),
  }).pipe(
    Effect.flatMap(readAnswer(SLACK_METHOD.CHAT_POST_MESSAGE, PostedSchema)),
    Effect.map((message): SlackMessage => ({ channel: message.channel, ts: message.ts })),
  );
}

function sharedTs(
  api: SlackWebApi,
  fileId: string,
  channel: string,
): Effect.Effect<string, SlackBotFailure | SlackShareUnread> {
  return api(SLACK_METHOD.FILES_INFO, { file: fileId }).pipe(
    Effect.flatMap(readAnswer(SLACK_METHOD.FILES_INFO, FileInfoSchema)),
    Effect.flatMap(({ file }) => {
      const shares = file.shares?.public?.[channel] ?? file.shares?.private?.[channel] ?? [];
      const ts = shares.at(-1)?.ts;

      return ts === undefined ? Effect.fail(new SlackShareUnread()) : Effect.succeed(ts);
    }),
    Effect.retry({ schedule: Schedule.spaced(SHARE_READ.SPACED), times: SHARE_READ.TIMES }),
  );
}

function withUnsentSaid(
  content: SlackMessageContent,
  unsent: readonly SlackUpload[],
): SlackMessageContent {
  return unsent.length === 0 || content.withUnsent === undefined
    ? content
    : { ...content, ...content.withUnsent(unsent) };
}

const messageWithFiles = Effect.fnUntraced(function* (
  api: SlackWebApi,
  transfer: SlackFileTransfer,
  place: SlackPlace,
  wanted: SlackMessageContent,
  voice: SlackVoice,
) {
  const uploads = wanted.files ?? [];

  const outcomes = yield* Effect.forEach(uploads, (file) =>
    sentFile(api, transfer, file).pipe(
      Effect.map(Option.some),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            "The Slack bot could not upload a file, so the message says it was not sent",
            failure.message,
          ),
          Option.none<{ readonly id: string; readonly title: string }>(),
        ),
      ),
    ),
  );

  const sent = outcomes.flatMap((one) => (Option.isSome(one) ? [one.value] : []));

  const content = withUnsentSaid(
    wanted,
    uploads.filter((_, index) => Option.isNone(outcomes[index] ?? Option.none())),
  );

  const [first] = sent;

  if (first === undefined) return yield* postedMessage(api, place, content, voice);
  const files = JSON.stringify(sent);

  const shared = yield* Effect.result(
    api(SLACK_METHOD.FILES_COMPLETE_UPLOAD_EXTERNAL, {
      files,
      channel_id: place.channel,
      ...threadArgs(place),
      ...shareArgs(content, voice.customizes, voice.ownFace),
    }),
  );

  if (Result.isSuccess(shared) || shared.failure.code === undefined) {
    const ts = yield* sharedTs(api, first.id, place.channel);

    return { channel: place.channel, ts } satisfies SlackMessage;
  }

  yield* Effect.logWarning("The Slack bot could not share files in one message", shared.failure);
  const message = yield* postedMessage(api, place, withUnsentSaid(wanted, uploads), voice);
  yield* api(SLACK_METHOD.FILES_COMPLETE_UPLOAD_EXTERNAL, {
    files,
    channel_id: message.channel,
    thread_ts: place.threadTs ?? message.ts,
  }).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.logWarning(
        "The Slack bot posted a message but could not share its files under it",
        failure.message,
      ),
    ),
  );

  return message;
});

function sentMessage(
  api: SlackWebApi,
  transfer: SlackFileTransfer | undefined,
  place: SlackPlace,
  content: SlackMessageContent,
  voice: SlackVoice,
): Effect.Effect<SlackMessage, SlackBotFailure | SlackShareUnread> {
  const files = content.files ?? [];

  if (files.length === 0) return postedMessage(api, place, content, voice);

  return transfer === undefined
    ? postedMessage(api, place, withUnsentSaid(content, files), voice)
    : messageWithFiles(api, transfer, place, content, voice);
}

function slackWorkspaceBotOver(
  organizationId: string,
  api: SlackWebApi | undefined,
  transfer?: SlackFileTransfer,
  customizes = true,
  ownFace?: string,
): SlackWorkspaceBot {
  if (api === undefined) {
    return {
      connected: false,
      team: Effect.fail(new SlackBotFailure({ method: SLACK_METHOD.AUTH_TEST })),
      dm: () => Effect.succeedNone,
      memberOf: (teamId, slackUserId) => slackMemberOf(organizationId, teamId, slackUserId),
      update: () => Effect.succeed(false),
      post: () => Effect.succeedNone,
      reply: () => Effect.succeedNone,
      threadMessages: () => Effect.succeed([]),
      readThread: () =>
        Effect.fail(new SlackBotFailure({ method: SLACK_METHOD.CONVERSATIONS_REPLIES })),
      history: () =>
        Effect.fail(new SlackBotFailure({ method: SLACK_METHOD.CONVERSATIONS_HISTORY })),
      memberSlackId: () => Effect.succeedNone,
      userName: () => Effect.succeedNone,
      userCard: () => Effect.succeedNone,
      message: () => Effect.succeedNone,
      permalink: () => Effect.succeedNone,
      userEmail: () => Effect.succeedNone,
      teammate: () => Effect.succeedNone,
      channelName: () => Effect.succeedNone,
      usergroupHandles: Effect.succeed(new Map<string, string>()),
      channels: Effect.succeedNone,
      join: () => Effect.succeed(false),
      leave: () => Effect.succeed(false),
      react: () => Effect.succeed(false),
      unreact: () => Effect.succeed(false),
      whisper: () => Effect.succeed(false),
      download: () => Effect.succeedNone,
      downloadInto: () => Effect.succeedNone,
    };
  }

  const voice: SlackVoice = { customizes, ownFace };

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

        const opened = yield* api(SLACK_METHOD.CONVERSATIONS_OPEN, { users: slackId.value }).pipe(
          Effect.flatMap(readAnswer(SLACK_METHOD.CONVERSATIONS_OPEN, OpenedSchema)),
        );

        const place = { channel: opened.channel.id, threadTs };

        return Option.some(yield* sentMessage(api, transfer, place, content, voice));
      }),
    memberOf: (teamId, slackUserId) => memberOfSlackUser(api, organizationId, teamId, slackUserId),
    update: (channel, ts, content) =>
      api(SLACK_METHOD.CHAT_UPDATE, { channel, ts, ...contentArgs(content) }).pipe(
        Effect.as(true),
        Effect.catch((cause) =>
          Effect.as(
            Effect.logWarning("The Slack bot could not update a message", cause.message),
            false,
          ),
        ),
      ),
    post: (channel, content) =>
      sentMessage(api, transfer, { channel, threadTs: undefined }, content, voice).pipe(
        Effect.map(Option.some),
      ),
    reply: (channel, threadTs, content) =>
      sentMessage(api, transfer, { channel, threadTs }, content, voice).pipe(
        Effect.map(Option.some),
      ),
    threadMessages: (channel, threadTs) =>
      latestInThread(api, channel, threadTs, Number(THREAD_PAGE_READ)).pipe(
        Effect.map(({ root, latest }) => [
          ...root,
          ...latest.filter((message) => message.ts !== threadTs),
        ]),
        Effect.catch((cause) =>
          Effect.as(Effect.logWarning("The Slack bot could not read a thread", cause.message), []),
        ),
      ),
    readThread: (channel, threadTs, limit) =>
      Effect.map(latestInThread(api, channel, threadTs, limit), ({ latest }) => latest),
    history: (channel, limit) =>
      api(SLACK_METHOD.CONVERSATIONS_HISTORY, { channel, limit: String(limit) }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CONVERSATIONS_HISTORY, RepliesSchema)(answer),
        ),
        Effect.map((answer) => threadMessagesOf(answer).slice(0, limit).toReversed()),
      ),
    memberSlackId: (userId) =>
      Effect.gen(function* () {
        const installation = yield* workspaceSlackInstallation(organizationId);

        if (Option.isNone(installation)) return Option.none<string>();

        return yield* memberSlackId(api, organizationId, installation.value.teamId, userId);
      }),
    userName: (slackUserId) =>
      api(SLACK_METHOD.USERS_INFO, { user: slackUserId }).pipe(
        Effect.flatMap((answer) => readAnswer(SLACK_METHOD.USERS_INFO, UserInfoSchema)(answer)),
        Effect.map(({ user }) =>
          firstName(user.profile?.display_name, user.profile?.real_name, user.real_name, user.name),
        ),
      ),
    userCard: (slackUserId) =>
      api(SLACK_METHOD.USERS_INFO, { user: slackUserId }).pipe(
        Effect.flatMap((answer) => readAnswer(SLACK_METHOD.USERS_INFO, UserInfoSchema)(answer)),
        Effect.map(({ user }) => cardOf(user)),
      ),
    message: (channel, ts) =>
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
      ),
    permalink: (channel, ts) =>
      api(SLACK_METHOD.CHAT_GET_PERMALINK, { channel, message_ts: ts }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CHAT_GET_PERMALINK, PermalinkSchema)(answer),
        ),
        Effect.map((answer) => Option.some(answer.permalink)),
      ),
    userEmail: (slackUserId) =>
      api(SLACK_METHOD.USERS_INFO, { user: slackUserId }).pipe(
        Effect.flatMap((answer) => readAnswer(SLACK_METHOD.USERS_INFO, UserInfoSchema)(answer)),
        Effect.map((answer) => Option.fromNullishOr(answer.user.profile?.email)),
      ),
    teammate: (slackUserId, teamId) =>
      api(SLACK_METHOD.USERS_INFO, { user: slackUserId }).pipe(
        Effect.flatMap((answer) => readAnswer(SLACK_METHOD.USERS_INFO, UserInfoSchema)(answer)),
        Effect.map((answer) => teammateOf(answer.user, teamId)),
      ),
    channelName: (channel) =>
      api(SLACK_METHOD.CONVERSATIONS_INFO, { channel }).pipe(
        Effect.flatMap((answer) =>
          readAnswer(SLACK_METHOD.CONVERSATIONS_INFO, ChannelInfoSchema)(answer),
        ),
        Effect.map((answer) => Option.some(answer.channel.name)),
      ),
    usergroupHandles: api(SLACK_METHOD.USERGROUPS_LIST, {}).pipe(
      Effect.flatMap((answer) =>
        readAnswer(SLACK_METHOD.USERGROUPS_LIST, UsergroupsSchema)(answer),
      ),
      Effect.map(
        (answer) => new Map(answer.usergroups.map((group) => [group.id, group.handle] as const)),
      ),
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
      api(SLACK_METHOD.REACTIONS_ADD, { channel, timestamp: ts, name: emoji }).pipe(
        Effect.as(true),
        Effect.catch((cause) => {
          if (cause.code === SLACK_REACTION_ERROR.ALREADY_REACTED) return Effect.succeed(true);

          if (cause.code === SLACK_REACTION_ERROR.MISSING_SCOPE) return Effect.succeed(false);

          return Effect.as(
            Effect.logWarning("The Slack bot could not react to a message", cause.message),
            false,
          );
        }),
      ),
    unreact: (channel, ts, emoji) =>
      api(SLACK_METHOD.REACTIONS_REMOVE, { channel, timestamp: ts, name: emoji }).pipe(
        Effect.as(true),
        Effect.catch((cause) => {
          if (cause.code === SLACK_REACTION_ERROR.NO_REACTION) return Effect.succeed(true);

          if (cause.code === SLACK_REACTION_ERROR.MISSING_SCOPE) return Effect.succeed(false);

          return Effect.as(
            Effect.logWarning(
              "The Slack bot could not take a reaction off a message",
              cause.message,
            ),
            false,
          );
        }),
      ),
    whisper: (channel, user, threadTs, text) =>
      succeeded("post a note only one member sees")(
        api(SLACK_METHOD.CHAT_POST_EPHEMERAL, {
          channel,
          user,
          text,
          ...(threadTs === undefined ? undefined : { thread_ts: threadTs }),
        }),
      ),
    download: (url, maxBytes) =>
      transfer === undefined
        ? Effect.succeedNone
        : transfer.read(url, maxBytes).pipe(Effect.map(Option.some)),
    downloadInto: (url, maxBytes, into) =>
      transfer === undefined
        ? Effect.succeedNone
        : Effect.scoped(
            Effect.flatMap(transfer.open(url, maxBytes).pipe(Effect.map(Option.some)), (opened) =>
              Option.isNone(opened)
                ? Effect.succeedNone
                : Effect.map(into(opened.value), Option.some),
            ),
          ),
  };
}

function memberRefusalOf(cause: { readonly code?: string | undefined }): SlackMemberRefusal {
  const { code } = cause;

  if (code === undefined)
    return new SlackMemberRefusal({ reason: SLACK_MEMBER_REFUSAL.UNANSWERED });

  if (SLACK_REVOKED_CODES.has(code)) {
    return new SlackMemberRefusal({ reason: SLACK_MEMBER_REFUSAL.REVOKED, code });
  }

  return new SlackMemberRefusal({
    reason: SLACK_REFUSED_CODES.has(code)
      ? SLACK_MEMBER_REFUSAL.REFUSED
      : SLACK_MEMBER_REFUSAL.UNANSWERED,
    code,
  });
}

const MEMBER_VOICE: SlackVoice = { customizes: false, ownFace: undefined };

function slackMemberVoiceOver(
  grant: string | undefined,
  slackUserId: string,
  api: SlackWebApi,
): SlackMemberVoice {
  return {
    grant,
    slackUserId,
    reply: (channel, threadTs, content) =>
      postedMessage(api, { channel, threadTs }, content, MEMBER_VOICE).pipe(
        Effect.mapError(memberRefusalOf),
      ),
    update: (channel, ts, content) =>
      api(SLACK_METHOD.CHAT_UPDATE, { channel, ts, ...contentArgs(content) }).pipe(
        Effect.asVoid,
        Effect.mapError(memberRefusalOf),
      ),
    react: (channel, ts, emoji, reacted) =>
      api(reacted ? SLACK_METHOD.REACTIONS_ADD : SLACK_METHOD.REACTIONS_REMOVE, {
        channel,
        timestamp: ts,
        name: emoji,
      }).pipe(
        Effect.asVoid,
        Effect.catchIf(
          (cause) =>
            cause.code ===
            (reacted ? SLACK_REACTION_ERROR.ALREADY_REACTED : SLACK_REACTION_ERROR.NO_REACTION),
          () => Effect.void,
        ),
        Effect.mapError(memberRefusalOf),
      ),
  };
}

const borrowableSignIn = Effect.fnUntraced(function* (
  borrowed: SlackWebApi,
  organizationId: string,
  userId: string,
  claim: (slackUserId: string) => TaskStoreEffect<boolean>,
) {
  const installation = yield* workspaceSlackInstallation(organizationId);

  if (Option.isNone(installation)) return Option.none<BorrowedSignIn>();
  const { teamId } = installation.value;

  for (const connection of yield* readIntegrationConnections(userId)) {
    if (connection.provider !== INTEGRATION_PROVIDER.SLACK) continue;

    if (connection.status !== INTEGRATION_ROW_STATUS.CONNECTED) continue;
    const { connectSubject } = connection;
    const found = yield* connectedSlackIdOrSkip(borrowed, teamId, connectSubject);

    if (Option.isNone(found)) continue;

    if (yield* claim(found.value)) {
      return Option.some<BorrowedSignIn>({ slackUserId: found.value, connectSubject });
    }
  }

  return Option.none<BorrowedSignIn>();
});

interface BorrowedSignIn {
  readonly slackUserId: string;
  readonly connectSubject: string;
}

const borrowedVoice = Effect.fnUntraced(function* (
  borrowed: SlackWebApi,
  organizationId: string,
  userId: string,
) {
  const signIn = yield* borrowableSignIn(borrowed, organizationId, userId, (slackUserId) =>
    lockSlackMemberAs(organizationId, userId, slackUserId),
  );

  if (Option.isNone(signIn)) return Option.none<SlackMemberVoice>();
  const { slackUserId, connectSubject } = signIn.value;
  const api: SlackWebApi = (method, args) => borrowed(method, args, connectSubject);

  return Option.some(slackMemberVoiceOver(undefined, slackUserId, api));
});

function voiceBorrowableOf(borrowed: SlackWebApi | undefined): SlackBotService["voiceBorrowable"] {
  return (organizationId, userId) => {
    if (borrowed === undefined) return Effect.succeed(false);

    return Effect.map(
      borrowableSignIn(borrowed, organizationId, userId, (slackUserId) =>
        slackIdFreeFor(organizationId, userId, slackUserId),
      ),
      Option.isSome,
    );
  };
}

function memberVoiceOf(
  calls: SlackMemberCalls | undefined,
  borrowed: SlackWebApi | undefined,
): SlackBotService["memberVoice"] {
  return (organizationId, userId) =>
    Effect.gen(function* () {
      if (calls !== undefined) {
        const held = yield* heldSlackMemberToken(calls.ring, organizationId, userId);

        if (Option.isSome(held)) {
          const { grant, slackUserId, token } = held.value;

          return Option.some(slackMemberVoiceOver(grant, slackUserId, calls.api(token)));
        }
      }

      if (borrowed === undefined) return Option.none<SlackMemberVoice>();

      return yield* borrowedVoice(borrowed, organizationId, userId);
    });
}

function voicedBy(bot: SlackWorkspaceBot, sender: SlackSender | undefined): SlackAgentBot {
  if (sender === undefined) return { ...bot, managerApp: false };

  const voiced = (content: SlackMessageContent) => ({
    ...content,
    sender: content.sender ?? sender,
  });

  return {
    ...bot,
    managerApp: false,
    dm: (userId, content, threadTs) => bot.dm(userId, voiced(content), threadTs),
    post: (channel, content) => bot.post(channel, voiced(content)),
    reply: (channel, threadTs, content) => bot.reply(channel, threadTs, voiced(content)),
  };
}

function sharedBotFor(
  forWorkspace: SlackBotService["forWorkspace"],
  agent: Agent,
): Effect.Effect<SlackAgentBot, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const bot = yield* forWorkspace(agent.organizationId);

    return voicedBy(bot, yield* slackSenderOf(agent));
  });
}

export function slackThreadBot(
  slack: SlackBotService,
  agent: Agent,
  thread: { readonly origin: SlackThreadOrigin },
): Effect.Effect<SlackAgentBot, StoreFailure, DatabaseServices> {
  return thread.origin === SLACK_THREAD_ORIGIN.START
    ? sharedBotFor(slack.forWorkspace, agent)
    : slack.forAgent(agent);
}

export const slackBotConfigured: Effect.Effect<boolean, never, SlackBot | SlackApp> = Effect.gen(
  function* () {
    if (!(yield* SlackBot).configured) return false;

    return Result.isSuccess(yield* Effect.result((yield* SlackApp).settings));
  },
);

export function slackBotOver(
  api: SlackWebApi | undefined,
  transfer?: SlackFileTransfer,
  members?: SlackMemberCalls,
): SlackBotService {
  const forWorkspace: SlackBotService["forWorkspace"] = (organizationId) =>
    Effect.succeed(slackWorkspaceBotOver(organizationId, api, transfer));

  return {
    configured: api !== undefined,
    memberVoice: memberVoiceOf(api === undefined ? undefined : members, api),
    voiceBorrowable: voiceBorrowableOf(api),
    forWorkspace,
    forAgent: (agent) => sharedBotFor(forWorkspace, agent),
  };
}

function tokenFor(
  method: SlackMethod,
  token: Redacted.Redacted<string> | undefined,
  members: ConnectorService,
  memberSubject: string | undefined,
): Effect.Effect<Redacted.Redacted<string>, SlackBotFailure> {
  if (memberSubject === undefined) {
    return token === undefined
      ? Effect.fail(new SlackBotFailure({ method }))
      : Effect.succeed(token);
  }

  return members.token(memberSubject, { fresh: false }).pipe(
    Effect.map((issued) => issued.token),
    Effect.mapError(() => new SlackBotFailure({ method })),
  );
}

function botFailureOf({ method, code }: SlackCallFailure): SlackBotFailure {
  return new SlackBotFailure(code === undefined ? { method } : { method, code });
}

function slackWebApi(
  token: Redacted.Redacted<string> | undefined,
  members: ConnectorService,
  client: HttpClient.HttpClient,
): SlackWebApi {
  return (method, args, memberSubject) =>
    tokenFor(method, token, members, memberSubject).pipe(
      Effect.flatMap((bearer) =>
        slackCall(method, args, SLACK_CALL_AUTH.bearer(bearer)).pipe(Effect.mapError(botFailureOf)),
      ),
      Effect.provideService(HttpClient.HttpClient, client),
    );
}

const SLACK_FILE_HOST = "files.slack.com";

function isHttpsOn(url: string, host: string | undefined): boolean {
  const parsed = URL.parse(url);

  return (
    parsed !== null &&
    parsed.protocol === "https:" &&
    (host === undefined || parsed.hostname === host)
  );
}

function slackFileTransfer(
  token: Redacted.Redacted<string>,
  client: HttpClient.HttpClient,
): SlackFileTransfer {
  const failed = () => new SlackFileFailure();

  return {
    send: (url, body) =>
      Effect.gen(function* () {
        if (!isHttpsOn(url, undefined)) return yield* Effect.fail(failed());
        const fetch = yield* FetchHttpClient.Fetch;

        const init: RequestInit & { readonly duplex: "half" } = {
          method: "POST",
          headers: {
            "content-type": "application/octet-stream",
            "content-length": String(body.byteCount),
          },
          body: body.stream,
          duplex: "half",
        };

        const answer = yield* Effect.tryPromise({
          try: (signal) => fetch(url, { ...init, signal }),
          catch: failed,
        });

        yield* Effect.promise(
          () => answer.body?.cancel().catch(() => undefined) ?? Promise.resolve(),
        );

        if (!answer.ok) return yield* Effect.fail(failed());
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
    open: (url, maxBytes) =>
      Effect.gen(function* () {
        if (!isHttpsOn(url, SLACK_FILE_HOST)) return yield* Effect.fail(failed());
        const request = HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(token));

        const response = yield* client
          .execute(request)
          .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk), Effect.mapError(failed));

        const size = Number(response.headers["content-length"]);

        if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) {
          return yield* Effect.fail(failed());
        }

        return { stream: Stream.toReadableStream(response.stream), byteCount: size };
      }),
  };
}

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

    const botOver = (
      organizationId: string,
      token: Redacted.Redacted<string>,
      customizes: boolean,
      ownFace?: string,
    ) =>
      slackWorkspaceBotOver(
        organizationId,
        slackWebApi(token, members, client),
        slackFileTransfer(token, client),
        customizes,
        ownFace,
      );

    const forWorkspace: SlackBotService["forWorkspace"] = (organizationId) =>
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
              botOver(organizationId, token, scopes.includes(CUSTOMIZE_SCOPE)),
          }),
        ),
      );

    const forAgent: SlackBotService["forAgent"] = (agent) =>
      Effect.gen(function* () {
        if (onPrivateSide(agent)) return yield* sharedBotFor(forWorkspace, agent);

        const app = yield* slackManagerAppOfAgent(ring.value, agent.organizationId, agent.id).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning("The Slack bot could not read a Manager's app", failure._tag),
              Option.none(),
            ),
          ),
        );

        const installed = Option.flatMap(
          Option.filter(app, ({ state }) => state === SLACK_MANAGER_APP_STATE.INSTALLED),
          ({ bot }) => bot,
        );

        if (Option.isNone(installed)) return yield* sharedBotFor(forWorkspace, agent);

        const token = installed.value.token;

        return {
          ...botOver(agent.organizationId, token, false, managerFaceUrl(agent)),
          managerApp: true,
        };
      });

    const borrowed = slackWebApi(undefined, members, client);

    const memberVoice = memberVoiceOf(
      { ring: ring.value, api: (token) => slackWebApi(token, members, client) },
      borrowed,
    );

    const voiceBorrowable = voiceBorrowableOf(borrowed);

    return { configured: true, memberVoice, voiceBorrowable, forWorkspace, forAgent };
  }),
);
