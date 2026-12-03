import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { mcpClientRevoke, mcpClientsRead } from "./mcp-client-operations.js";

export interface McpClientsProcedureSeams {
  resolveUserId: UserIdResolver;
  memberMcpServerUrl: string;
}

export function mcpClientsProcedures(seams: McpClientsProcedureSeams) {
  const signedIn = hosted.mcpClients.use(accountMiddleware(seams.resolveUserId));

  return {
    list: signedIn.list.effect(function* ({ context }) {
      return yield* mcpClientsRead(context.userId, seams.memberMcpServerUrl);
    }),
    revoke: signedIn.revoke.effect(function* ({ context, input }) {
      return yield* mcpClientRevoke(context.userId, input.query.clientId, seams.memberMcpServerUrl);
    }),
  };
}
