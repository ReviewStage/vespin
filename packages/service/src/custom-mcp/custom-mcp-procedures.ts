import {
  type CustomMcpOwner,
  readCustomMcpServer,
} from "@repo/database/models/custom-mcp-server-store";
import { hostedOperations } from "@repo/features/contract";
import { CUSTOM_MCP_STATUS, type CustomMcpServersAnswer } from "@repo/features/custom-mcp-wire";
import { Effect } from "effect";
import { hostedStoreOrUnavailable, type UserIdResolver } from "../http/http-effect.js";
import { settleCustomMcpAsks } from "../inbox/setup-asks.js";
import { askedIntegrationOwner } from "../integrations/integration-owner.js";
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

function settleIfConnected(
  owner: CustomMcpOwner,
  name: string,
  { servers }: CustomMcpServersAnswer,
) {
  const connected = servers.find(
    (each) => each.name === name && each.status === CUSTOM_MCP_STATUS.CONNECTED,
  );

  return connected === undefined ? Effect.void : settleCustomMcpAsks(owner, connected);
}

export function customMcpProcedures(seams: CustomMcpProcedureSeams) {
  const resource = hosted.customMcpServers.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["customMcpServers.list"], function* ({ input, db }) {
      const owner = yield* askedIntegrationOwner(db, input.workspaceId);

      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, owner);
    }),

    add: handle(hostedOperations["customMcpServers.add"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;
      const owner = yield* askedIntegrationOwner(db, input.workspaceId);
      const answer = yield* onPublicFetch(addCustomMcpServer(ring, owner, input, request.url));

      if (answer.added) {
        yield* settleIfConnected(owner, input.name, answer);
      }

      return answer;
    }),

    update: handle(hostedOperations["customMcpServers.update"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;
      const owner = yield* askedIntegrationOwner(db, input.workspaceId);

      const before = yield* hostedStoreOrUnavailable(readCustomMcpServer(owner, input.server));
      const answer = yield* onPublicFetch(updateCustomMcpServer(ring, owner, input, request.url));

      if (answer.updated && before?.status === CUSTOM_MCP_STATUS.SIGN_IN) {
        yield* settleIfConnected(owner, input.name, answer);
      }

      return answer;
    }),

    delete: handle(hostedOperations["customMcpServers.delete"], function* ({ input, db }) {
      const owner = yield* askedIntegrationOwner(db, input.workspaceId);
      yield* deleteCustomMcpServer(owner, input.name);

      return yield* listCustomMcpServersAnswer(yield* keyRingIfHeld, owner);
    }),

    signIn: handle(hostedOperations["customMcpServers.signIn"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;
      const owner = yield* askedIntegrationOwner(db, input.workspaceId);

      return yield* onPublicFetch(signInCustomMcpServer(ring, owner, input.name, request.url));
    }),
  });
}
