import { hostedOperations } from "@repo/features/contract";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  connectedSlackBot,
  disconnectSlackBot,
  installSlackBot,
  listWorkspaceSlackChannels,
  readSlackBot,
  setSlackNotifications,
} from "./slack-bot-operations.js";

export interface SlackBotProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function slackBotProcedures(seams: SlackBotProcedureSeams) {
  const resource = hosted.workspaceSlackBot.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    read: handle(hostedOperations["workspaceSlackBot.read"], function* ({ input, userId }) {
      return yield* readSlackBot(userId, input.workspaceId);
    }),
    channels: handle(hostedOperations["workspaceSlackBot.channels"], function* ({ input, userId }) {
      return yield* listWorkspaceSlackChannels(userId, input.workspaceId);
    }),
    install: handle(
      hostedOperations["workspaceSlackBot.install"],
      function* ({ input, userId, request }) {
        const { origin } = new URL(request.url);

        return yield* installSlackBot(userId, input.workspaceId, origin);
      },
    ),
    disconnect: handle(
      hostedOperations["workspaceSlackBot.disconnect"],
      function* ({ input, userId }) {
        return yield* disconnectSlackBot(userId, input.workspaceId);
      },
    ),
    notifications: handle(
      hostedOperations["workspaceSlackBot.notifications"],
      function* ({ input, userId }) {
        return yield* setSlackNotifications(userId, input.workspaceId, input.notifications);
      },
    ),
    repository: handle(
      hostedOperations["workspaceSlackBot.repository"],
      function* ({ input, userId }) {
        return yield* connectedSlackBot(userId, input.workspaceId);
      },
    ),
    channel: handle(hostedOperations["workspaceSlackBot.channel"], function* ({ input, userId }) {
      return yield* connectedSlackBot(userId, input.workspaceId);
    }),
  });
}
