import { hostedOperations } from "@repo/features/contract";
import { SETTINGS_PAGE } from "@repo/settings";
import type { UserIdResolver } from "../http/http-effect.js";
import { settleSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted, hostedKeyRing, keyRingIfHeld } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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
  const resource = hosted.customMcpServers.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["customMcpServers.list"], function* ({ db }) {
      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, db);
    }),

    add: handle(hostedOperations["customMcpServers.add"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;
      const answer = yield* onPublicFetch(addCustomMcpServer(ring, db, input, request.url));

      if (answer.added) yield* settleSetupAsks(db.userId, SETTINGS_PAGE.CONNECTED_ACCOUNTS);

      return answer;
    }),

    update: handle(hostedOperations["customMcpServers.update"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;

      return yield* onPublicFetch(updateCustomMcpServer(ring, db, input, request.url));
    }),

    delete: handle(hostedOperations["customMcpServers.delete"], function* ({ input, db }) {
      yield* deleteCustomMcpServer(db, input.name);

      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, db);
    }),

    signIn: handle(hostedOperations["customMcpServers.signIn"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;

      return yield* onPublicFetch(signInCustomMcpServer(ring, db, input.name, request.url));
    }),
  });
}
