import { SETTINGS_PAGE } from "@repo/settings";
import type { UserIdResolver } from "../http/http-effect.js";
import { settleSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted, keyRingIfHeld, keyRingMiddleware } from "../orpc/base.js";
import {
  addCustomMcpServer,
  deleteCustomMcpServer,
  listCustomMcpServersAnswer,
  signInCustomMcpServer,
  updateCustomMcpServer,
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
      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, userId);
    }),

    add: keyed.add.effect(function* ({ input, context: { userId, ring, request } }) {
      const answer = yield* onPublicFetch(addCustomMcpServer(ring, userId, input, request.url));

      if (answer.added) yield* settleSetupAsks(userId, SETTINGS_PAGE.CONNECTED_ACCOUNTS);

      return answer;
    }),

    update: keyed.update.effect(function* ({ input, context: { userId, ring, request } }) {
      return yield* onPublicFetch(updateCustomMcpServer(ring, userId, input, request.url));
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { userId } }) {
      yield* deleteCustomMcpServer(userId, input.name);

      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, userId);
    }),

    signIn: keyed.signIn.effect(function* ({ input, context: { userId, ring, request } }) {
      return yield* onPublicFetch(signInCustomMcpServer(ring, userId, input.name, request.url));
    }),
  };
}
