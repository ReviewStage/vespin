import { runningAgentsOnDevices } from "@repo/database/models/agent-store";
import { workspaceMachinesOf } from "@repo/database/models/device-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { hostedOperations } from "@repo/features/contract";
import {
  WORKSPACE_MACHINES_BOUNDS,
  WORKSPACE_MEMBERS_QUERY,
  WORKSPACE_ROLE,
} from "@repo/features/workspace-wire";
import { isExperiment, isWorkspaceExperiment } from "@repo/settings";
import { Clock, Duration, Effect } from "effect";
import { ONLINE_WITHIN } from "../agents/machine-routing.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { listWorkspaces } from "../live/reads/workspaces.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { workspaceAs } from "./workspace-access.js";
import { createdWorkspace, pluginWriteOrUnavailable } from "./workspace-create.js";
import { workspaceDelete } from "./workspace-delete.js";
import {
  workspaceLeave,
  workspaceMemberRemove,
  workspaceMemberRoleChange,
  workspaceTransfer,
} from "./workspace-member-operations.js";
import {
  workspaceMembersRead,
  workspaceNow,
  workspacePhotoSet,
  workspacePullRequestFooterSet,
  workspaceRename,
  workspaceSlugSet,
} from "./workspace-operations.js";

export interface WorkspacesProcedureSeams {
  resolveUserId: UserIdResolver;
  workspaces: WorkspaceSeams;
}

export function workspacesProcedures(seams: WorkspacesProcedureSeams) {
  const account = hosted.workspaces.use(accountMiddleware(seams.resolveUserId));

  return account.router({
    list: handle(hostedOperations["workspaces.list"], function* ({ userId }) {
      yield* pluginWriteOrUnavailable(ensurePersonalWorkspace(userId, seams.workspaces));

      return { workspaces: yield* hostedStoreOrUnavailable(listWorkspaces(userId)) };
    }),
    create: handle(hostedOperations["workspaces.create"], function* ({ input, userId }) {
      return { workspace: yield* createdWorkspace(seams.workspaces, userId, input.name) };
    }),
    members: handle(hostedOperations["workspaces.members"], function* ({ input, db }) {
      return yield* workspaceMembersRead(db, input[WORKSPACE_MEMBERS_QUERY.WORKSPACE_ID]);
    }),
    machines: handle(hostedOperations["workspaces.machines"], function* ({ input, db, userId }) {
      const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);

      const listenedSince = new Date(
        (yield* Clock.currentTimeMillis) - Duration.toMillis(ONLINE_WITHIN),
      );

      const machines = yield* hostedStoreOrUnavailable(
        workspaceMachinesOf(userId, workspace.id, listenedSince, input.userId),
      );

      const running = yield* hostedStoreOrUnavailable(
        runningAgentsOnDevices(
          userId,
          workspace.id,
          machines.map((machine) => machine.id),
          WORKSPACE_MACHINES_BOUNDS.MAX_RUNNING_PER_MACHINE,
        ),
      );

      return {
        machines: machines.map((machine) => {
          const on = running.get(machine.id);

          return { ...machine, running: on?.agents ?? [], runningCount: on?.count ?? 0 };
        }),
      };
    }),
    removeMember: handle(hostedOperations["workspaces.removeMember"], function* ({ input, db }) {
      return yield* workspaceMemberRemove(db, input.workspaceId, input.userId);
    }),
    changeRole: handle(hostedOperations["workspaces.changeRole"], function* ({ input, db }) {
      return yield* workspaceMemberRoleChange(db, input.workspaceId, input.userId, input.role);
    }),
    transfer: handle(hostedOperations["workspaces.transfer"], function* ({ input, db }) {
      return yield* workspaceTransfer(db, input.workspaceId, input.userId);
    }),
    leave: handle(hostedOperations["workspaces.leave"], function* ({ input, db }) {
      return yield* workspaceLeave(db, input.workspaceId);
    }),
    delete: handle(hostedOperations["workspaces.delete"], function* ({ input, db }) {
      return yield* workspaceDelete(db, input.workspaceId, input.ifAlone === true);
    }),
    rename: handle(hostedOperations["workspaces.rename"], function* ({ input, db }) {
      return yield* workspaceRename(db, input.workspaceId, input.name);
    }),
    setSlug: handle(hostedOperations["workspaces.setSlug"], function* ({ input, db }) {
      return yield* workspaceSlugSet(db, input.workspaceId, input.slug);
    }),
    setPhoto: handle(hostedOperations["workspaces.setPhoto"], function* ({ input, db }) {
      return yield* workspacePhotoSet(db, input.workspaceId, input.photo);
    }),
    setExperiment: handle(hostedOperations["workspaces.setExperiment"], function* ({ input, db }) {
      const { workspaceId, experiment, on } = input;

      if (!isExperiment(experiment) || !isWorkspaceExperiment(experiment)) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
      yield* hostedStoreOrUnavailable(setWorkspaceExperiment(scoped, { experiment, on }));

      return yield* workspaceNow(db, workspaceId);
    }),
    setPullRequestFooter: handle(
      hostedOperations["workspaces.setPullRequestFooter"],
      function* ({ input, db }) {
        return yield* workspacePullRequestFooterSet(db, input.workspaceId);
      },
    ),
  });
}
