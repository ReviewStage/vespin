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
    list: signedIn.list.effect(function* ({ context: { db } }) {
      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, db);
    }),

    add: keyed.add.effect(function* ({ input, context: { db, ring, request } }) {
      const answer = yield* onPublicFetch(addCustomMcpServer(ring, db, input, request.url));

      if (answer.added) yield* settleSetupAsks(db.userId, SETTINGS_PAGE.CONNECTED_ACCOUNTS);

      return answer;
    }),

    update: keyed.update.effect(function* ({ input, context: { db, ring, request } }) {
      return yield* onPublicFetch(updateCustomMcpServer(ring, db, input, request.url));
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { db } }) {
      yield* deleteCustomMcpServer(db, input.name);

      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, db);
    }),

    signIn: keyed.signIn.effect(function* ({ input, context: { db, ring, request } }) {
      return yield* onPublicFetch(signInCustomMcpServer(ring, db, input.name, request.url));
    }),
  };
}
