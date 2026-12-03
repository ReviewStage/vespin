import { Effect } from "effect";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";
import {
  addCustomMcpServer,
  deleteCustomMcpServer,
  listCustomMcpServersAnswer,
} from "./custom-mcp-servers.js";
import { publicHttpClient } from "./public-fetch.js";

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

    add: keyed.add.effect(function* ({ input, context: { userId, ring } }) {
      return yield* addCustomMcpServer(ring, userId, input).pipe(Effect.provide(publicHttpClient));
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { userId } }) {
      return yield* deleteCustomMcpServer(userId, input.name);
    }),
  };
}
