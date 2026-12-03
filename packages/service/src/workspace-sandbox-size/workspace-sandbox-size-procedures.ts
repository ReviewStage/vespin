import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { chooseSandboxSize, readSandboxSize, sandboxesMovedTo } from "./workspace-sandbox-size.js";

export interface WorkspaceSandboxSizeProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceSandboxSizeProcedures(seams: WorkspaceSandboxSizeProcedureSeams) {
  const signedIn = hosted.workspaceSandboxSize.use(accountMiddleware(seams.resolveUserId));

  return {
    read: signedIn.read.effect(function* ({ input, context: { userId } }) {
      return yield* readSandboxSize(userId, input.workspaceId);
    }),

    put: signedIn.put.effect(function* ({ input, context: { userId } }) {
      const standing = yield* readSandboxSize(userId, input.workspaceId);
      const chosen = yield* chooseSandboxSize(userId, input.workspaceId, input.vcpus);
      yield* sandboxesMovedTo(input.workspaceId, standing.vcpus, chosen.vcpus);

      return chosen;
    }),
  };
}
