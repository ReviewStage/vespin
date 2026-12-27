import { hostedOperations } from "@repo/features/contract";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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

  return signedIn.router({
    read: handle(hostedOperations["workspaceSandboxSetup.read"], function* ({ input, db }) {
      return yield* readSandboxSetup(db, input.workspaceId);
    }),

    putInstall: handle(
      hostedOperations["workspaceSandboxSetup.putInstall"],
      function* ({ input, db }) {
        return yield* saveInstallScript(db, input.workspaceId, input.script);
      },
    ),

    putRepository: handle(
      hostedOperations["workspaceSandboxSetup.putRepository"],
      function* ({ input, db }) {
        if (input.kind === REPOSITORY_SCRIPT_KIND.ARCHIVE) {
          return yield* readSandboxSetup(db, input.workspaceId);
        }

        return yield* saveRepositorySetup(db, input.workspaceId, input.repository, input.script);
      },
    ),

    putRunActions: handle(
      hostedOperations["workspaceSandboxSetup.putRunActions"],
      function* ({ input, db }) {
        return yield* saveRunActions(db, input.workspaceId, input.repository, input.actions);
      },
    ),

    editRunAction: handle(
      hostedOperations["workspaceSandboxSetup.editRunAction"],
      function* ({ input, db }) {
        return yield* editRunAction(db, input.workspaceId, input);
      },
    ),
  });
}
