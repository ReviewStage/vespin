import { hostedOperations } from "@repo/features/contract";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { readSandboxSize, sandboxResized } from "./workspace-sandbox-size.js";

export interface WorkspaceSandboxSizeProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceSandboxSizeProcedures(seams: WorkspaceSandboxSizeProcedureSeams) {
  const signedIn = hosted.workspaceSandboxSize.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    read: handle(hostedOperations["workspaceSandboxSize.read"], function* ({ input, userId }) {
      return yield* readSandboxSize(userId, input.workspaceId);
    }),

    put: handle(hostedOperations["workspaceSandboxSize.put"], function* ({ input, userId }) {
      return yield* sandboxResized(userId, input.workspaceId, input.vcpus);
    }),
  });
}
