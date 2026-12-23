import {
  slackMemberOf,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { Effect, Option, Schema } from "effect";
import {
  SLACK_REACTION_ERROR,
  SlackBotFailure,
  type SlackChannel,
  type SlackFileTransfer,
  type SlackMessage,
  type SlackTeam,
  type SlackTeammate,
  type SlackThreadedMessage,
  type SlackWebApi,
  type SlackWorkspaceBot,
} from "./slack-bot-contract.js";
import { memberOfSlackUser, memberSlackId } from "./slack-bot-members.js";
import { contentArgs, type SlackVoice, sentMessage } from "./slack-bot-messages.js";
import {
  latestInThread,
  RepliesSchema,
  readAnswer,
  THREAD_PAGE_READ,
  threadMessagesOf,
} from "./slack-bot-reads.js";
import { SLACK_METHOD } from "./slack-web-api.js";

const AuthTestSchema = Schema.Struct({
  team_id: Schema.String,
  team: Schema.String,
  user_id: Schema.optional(Schema.String),
});

const OpenedSchema = Schema.Struct({ channel: Schema.Struct({ id: Schema.String }) });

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
  response_metadata: Schema.optional(
    Schema.Struct({ next_cursor: Schema.optional(Schema.String) }),
  ),
});

const ChannelInfoSchema = Schema.Struct({ channel: Schema.Struct({ name: Schema.String }) });

const UsergroupsSchema = Schema.Struct({
  usergroups: Schema.Array(Schema.Struct({ id: Schema.String, handle: Schema.String })),
});

const CHANNELS_READ = "1000";

const CHANNEL_TYPES = "public_channel,private_channel";

const SINGLE_MESSAGE_READ = "2";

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

const listedChannels = Effect.fnUntraced(function* (api: SlackWebApi) {
  const channels: SlackChannel[] = [];
  let cursor: string | undefined;

  do {
    const answer = yield* api(SLACK_METHOD.CONVERSATIONS_LIST, {
      types: CHANNEL_TYPES,
      exclude_archived: "true",
      limit: CHANNELS_READ,
      ...(cursor === undefined ? undefined : { cursor }),
    }).pipe(Effect.flatMap(readAnswer(SLACK_METHOD.CONVERSATIONS_LIST, ChannelsSchema)));

    for (const channel of answer.channels) {
      channels.push({
        id: channel.id,
        name: channel.name,
        private: channel.is_private === true,
        member: channel.is_member === true,
        topic: channel.topic?.value ?? "",
      });
    }

    cursor = answer.response_metadata?.next_cursor || undefined;
  } while (cursor !== undefined);

  return channels;
});

export function slackWorkspaceBotOver(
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
        Effect.catch((cause) =>
          Effect.as(
            Effect.logWarning("The Slack bot could not read a message's link", cause.message),
            Option.none<string>(),
          ),
        ),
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
    channels: Effect.map(listedChannels(api), Option.some),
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
