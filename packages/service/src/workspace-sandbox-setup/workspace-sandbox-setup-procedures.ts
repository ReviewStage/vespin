import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  editRunAction,
  readSandboxSetup,
  saveInstallScript,
  saveRepositorySetup,
  saveRunActions,
} from "./workspace-sandbox-setup.js";

export interface WorkspaceSandboxSetupProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceSandboxSetupProcedures(seams: WorkspaceSandboxSetupProcedureSeams) {
  const signedIn = hosted.workspaceSandboxSetup.use(accountMiddleware(seams.resolveUserId));

  return {
    read: signedIn.read.effect(function* ({ input, context: { userId } }) {
      return yield* readSandboxSetup(userId, input.workspaceId);
    }),

    putInstall: signedIn.putInstall.effect(function* ({ input, context: { userId } }) {
      return yield* saveInstallScript(userId, input.workspaceId, input.script);
    }),

    putRepository: signedIn.putRepository.effect(function* ({ input, context: { userId } }) {
      if (input.kind === REPOSITORY_SCRIPT_KIND.ARCHIVE) {
        return yield* readSandboxSetup(userId, input.workspaceId);
      }

      return yield* saveRepositorySetup(userId, input.workspaceId, input.repository, input.script);
    }),

    putRunActions: signedIn.putRunActions.effect(function* ({ input, context: { userId } }) {
      return yield* saveRunActions(userId, input.workspaceId, input.repository, input.actions);
    }),

    editRunAction: signedIn.editRunAction.effect(function* ({ input, context: { userId } }) {
      return yield* editRunAction(userId, input.workspaceId, input);
    }),
  };
}
