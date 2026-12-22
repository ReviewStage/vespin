import type { DatabaseServices } from "@repo/database/core/query";
import type { CustomMcpOwner } from "@repo/database/models/custom-mcp-server-store";
import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { SETTINGS_PAGE } from "@repo/settings";
import { Effect } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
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

const customMcpOwnerOf = Effect.fn("web/customMcpOwnerOf")(function* (
  userId: string,
  workspaceId: string | undefined,
): Effect.fn.Return<CustomMcpOwner, HostedRefusal, DatabaseServices> {
  if (workspaceId === undefined) {
    const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(userId));

    if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { organizationId: home, userId };
  }

  if (!(yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return { organizationId: workspaceId, userId };
});

export function customMcpProcedures(seams: CustomMcpProcedureSeams) {
  const signedIn = hosted.customMcpServers.use(accountMiddleware(seams.resolveUserId));
  const keyed = signedIn.use(keyRingMiddleware);

  return {
    list: signedIn.list.effect(function* ({ input, context: { userId } }) {
      return yield* listCustomMcpServersAnswer(yield* customMcpOwnerOf(userId, input.workspaceId));
    }),

    add: keyed.add.effect(function* ({ input, context: { userId, ring, request } }) {
      const { workspaceId, ...added } = input;
      const owner = yield* customMcpOwnerOf(userId, workspaceId);
      const answer = yield* onPublicFetch(addCustomMcpServer(ring, owner, added, request.url));

      if (answer.added) {
        yield* settleWorkspaceSetupAsks(
          userId,
          owner.organizationId,
          SETTINGS_PAGE.CONNECTED_ACCOUNTS,
        );
      }

      return answer;
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { userId } }) {
      const owner = yield* customMcpOwnerOf(userId, input.workspaceId);

      return yield* deleteCustomMcpServer(owner, input.name);
    }),

    signIn: keyed.signIn.effect(function* ({ input, context: { userId, ring, request } }) {
      const owner = yield* customMcpOwnerOf(userId, input.workspaceId);

      return yield* onPublicFetch(signInCustomMcpServer(ring, owner, input.name, request.url));
    }),
  };
}
