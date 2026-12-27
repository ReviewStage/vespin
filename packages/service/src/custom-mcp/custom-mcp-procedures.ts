import { hostedOperations } from "@repo/features/contract";
import { SETTINGS_PAGE } from "@repo/settings";
import type { UserIdResolver } from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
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
        yield* settleWorkspaceSetupAsks(
          owner.userId,
          owner.organizationId,
          SETTINGS_PAGE.CONNECTED_ACCOUNTS,
        );
      }

      return answer;
    }),

    update: handle(hostedOperations["customMcpServers.update"], function* ({ input, db, request }) {
      const ring = yield* hostedKeyRing;
      const owner = yield* askedIntegrationOwner(db, input.workspaceId);

      return yield* onPublicFetch(updateCustomMcpServer(ring, owner, input, request.url));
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
