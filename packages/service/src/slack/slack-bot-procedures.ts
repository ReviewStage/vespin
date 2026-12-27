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
    read: handle(hostedOperations["workspaceSlackBot.read"], function* ({ input, db }) {
      return yield* readSlackBot(db, input.workspaceId);
    }),
    channels: handle(hostedOperations["workspaceSlackBot.channels"], function* ({ input, db }) {
      return yield* listWorkspaceSlackChannels(db, input.workspaceId);
    }),
    install: handle(
      hostedOperations["workspaceSlackBot.install"],
      function* ({ input, db, request }) {
        const { origin } = new URL(request.url);

        return yield* installSlackBot(db, input.workspaceId, origin);
      },
    ),
    disconnect: handle(hostedOperations["workspaceSlackBot.disconnect"], function* ({ input, db }) {
      return yield* disconnectSlackBot(db, input.workspaceId);
    }),
    notifications: handle(
      hostedOperations["workspaceSlackBot.notifications"],
      function* ({ input, db }) {
        return yield* setSlackNotifications(db, input.workspaceId, input.notifications);
      },
    ),
    repository: handle(hostedOperations["workspaceSlackBot.repository"], function* ({ input, db }) {
      return yield* connectedSlackBot(db, input.workspaceId);
    }),
    channel: handle(hostedOperations["workspaceSlackBot.channel"], function* ({ input, db }) {
      return yield* connectedSlackBot(db, input.workspaceId);
    }),
  });
}
