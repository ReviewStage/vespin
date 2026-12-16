import { presentedClient } from "@repo/features/client-identity";
import {
  REPOSITORY_SCRIPT_KIND,
  TASKLESS_SCRIPT_RUN_API_VERSION,
} from "@repo/features/workspace-sandbox-setup-wire";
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

function admitsTasklessRun(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= TASKLESS_SCRIPT_RUN_API_VERSION;
}

export function workspaceSandboxSetupProcedures(seams: WorkspaceSandboxSetupProcedureSeams) {
  const signedIn = hosted.workspaceSandboxSetup.use(accountMiddleware(seams.resolveUserId));

  return {
    read: signedIn.read.effect(function* ({ input, context: { userId, request } }) {
      return yield* readSandboxSetup(userId, input.workspaceId, admitsTasklessRun(request));
    }),

    putInstall: signedIn.putInstall.effect(function* ({ input, context: { userId, request } }) {
      return yield* saveInstallScript(
        userId,
        input.workspaceId,
        input.script,
        admitsTasklessRun(request),
      );
    }),

    putRepository: signedIn.putRepository.effect(function* ({
      input,
      context: { userId, request },
    }) {
      const admitTaskless = admitsTasklessRun(request);

      if (input.kind === REPOSITORY_SCRIPT_KIND.ARCHIVE) {
        return yield* readSandboxSetup(userId, input.workspaceId, admitTaskless);
      }

      return yield* saveRepositorySetup(
        userId,
        input.workspaceId,
        input.repository,
        input.script,
        admitTaskless,
      );
    }),

    putRunActions: signedIn.putRunActions.effect(function* ({
      input,
      context: { userId, request },
    }) {
      return yield* saveRunActions(
        userId,
        input.workspaceId,
        input.repository,
        input.actions,
        admitsTasklessRun(request),
      );
    }),

    editRunAction: signedIn.editRunAction.effect(function* ({
      input,
      context: { userId, request },
    }) {
      return yield* editRunAction(userId, input.workspaceId, input, admitsTasklessRun(request));
    }),
  };
}
