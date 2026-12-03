import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  changeSlackChannel,
  connectSlackBot,
  disconnectSlackBot,
  installSlackBot,
  readSlackBot,
  setSlackDefaultRepository,
  setSlackNotifications,
} from "./slack-bot-operations.js";

export interface SlackBotProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function slackBotProcedures(seams: SlackBotProcedureSeams) {
  const resource = hosted.workspaceSlackBot.use(accountMiddleware(seams.resolveUserId));

  return {
    read: resource.read.effect(function* ({ input, context }) {
      return yield* readSlackBot(context.userId, input.workspaceId);
    }),
    connect: resource.connect.effect(function* ({ input, context }) {
      return yield* connectSlackBot(context.userId, input.workspaceId);
    }),
    install: resource.install.effect(function* ({ input, context }) {
      const { origin } = new URL(context.request.url);

      return yield* installSlackBot(context.userId, input.workspaceId, origin);
    }),
    disconnect: resource.disconnect.effect(function* ({ input, context }) {
      return yield* disconnectSlackBot(context.userId, input.workspaceId);
    }),
    notifications: resource.notifications.effect(function* ({ input, context }) {
      return yield* setSlackNotifications(context.userId, input.workspaceId, input.notifications);
    }),
    repository: resource.repository.effect(function* ({ input, context }) {
      return yield* setSlackDefaultRepository(context.userId, input.workspaceId, input.repository);
    }),
    channel: resource.channel.effect(function* ({ input: { workspaceId, ...change }, context }) {
      return yield* changeSlackChannel(context.userId, workspaceId, change);
    }),
  };
}
