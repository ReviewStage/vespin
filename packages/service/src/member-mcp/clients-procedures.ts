import { hostedOperations } from "@repo/features/contract";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { mcpClientRevoke, mcpClientsRead } from "./mcp-client-operations.js";

export interface McpClientsProcedureSeams {
  resolveUserId: UserIdResolver;
  memberMcpServerUrl: string;
}

export function mcpClientsProcedures(seams: McpClientsProcedureSeams) {
  const resource = hosted.mcpClients.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["mcpClients.list"], function* ({ db }) {
      return yield* mcpClientsRead(db, seams.memberMcpServerUrl);
    }),
    revoke: handle(hostedOperations["mcpClients.revoke"], function* ({ input, db }) {
      return yield* mcpClientRevoke(db, input.query.clientId, seams.memberMcpServerUrl);
    }),
  });
}
