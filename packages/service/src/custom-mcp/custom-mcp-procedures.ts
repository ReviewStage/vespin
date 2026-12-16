import { SETTINGS_PAGE } from "@repo/settings";
import type { UserIdResolver } from "../http/http-effect.js";
import { settleSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";
import {
  addCustomMcpServer,
  deleteCustomMcpServer,
  listCustomMcpServersAnswer,
  signInCustomMcpServer,
} from "./custom-mcp-servers.js";
import { onPublicFetch } from "./public-fetch.js";

export interface CustomMcpProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function customMcpProcedures(seams: CustomMcpProcedureSeams) {
  const signedIn = hosted.customMcpServers.use(accountMiddleware(seams.resolveUserId));
  const keyed = signedIn.use(keyRingMiddleware);

  return {
    list: signedIn.list.effect(function* ({ context: { userId } }) {
      return yield* listCustomMcpServersAnswer(userId);
    }),

    add: keyed.add.effect(function* ({ input, context: { userId, ring, request } }) {
      const answer = yield* onPublicFetch(addCustomMcpServer(ring, userId, input, request.url));

      if (answer.added) yield* settleSetupAsks(userId, SETTINGS_PAGE.CONNECTED_ACCOUNTS);

      return answer;
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { userId } }) {
      return yield* deleteCustomMcpServer(userId, input.name);
    }),

    signIn: keyed.signIn.effect(function* ({ input, context: { userId, ring, request } }) {
      return yield* onPublicFetch(signInCustomMcpServer(ring, userId, input.name, request.url));
    }),
  };
}
