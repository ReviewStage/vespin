import { runningAgentsOnDevices } from "@repo/database/models/agent-store";
import { workspaceMachinesOf } from "@repo/database/models/device-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { hostedOperations } from "@repo/features/contract";
import { WORKSPACE_MACHINES_BOUNDS, WORKSPACE_MEMBERS_QUERY } from "@repo/features/workspace-wire";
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
import { answeredWorkspace, managedWorkspace } from "./workspace-access.js";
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
    members: handle(hostedOperations["workspaces.members"], function* ({ input, userId }) {
      return yield* workspaceMembersRead(userId, input[WORKSPACE_MEMBERS_QUERY.WORKSPACE_ID]);
    }),
    machines: handle(hostedOperations["workspaces.machines"], function* ({ input, userId }) {
      const workspace = yield* answeredWorkspace(userId, input.workspaceId);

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
    removeMember: handle(
      hostedOperations["workspaces.removeMember"],
      function* ({ input, userId }) {
        return yield* workspaceMemberRemove(userId, input.workspaceId, input.userId);
      },
    ),
    changeRole: handle(hostedOperations["workspaces.changeRole"], function* ({ input, userId }) {
      return yield* workspaceMemberRoleChange(userId, input.workspaceId, input.userId, input.role);
    }),
    transfer: handle(hostedOperations["workspaces.transfer"], function* ({ input, userId }) {
      return yield* workspaceTransfer(userId, input.workspaceId, input.userId);
    }),
    leave: handle(hostedOperations["workspaces.leave"], function* ({ input, userId }) {
      return yield* workspaceLeave(userId, input.workspaceId);
    }),
    delete: handle(hostedOperations["workspaces.delete"], function* ({ input, userId }) {
      return yield* workspaceDelete(userId, input.workspaceId, input.ifAlone === true);
    }),
    rename: handle(hostedOperations["workspaces.rename"], function* ({ input, userId }) {
      return yield* workspaceRename(userId, input.workspaceId, input.name);
    }),
    setSlug: handle(hostedOperations["workspaces.setSlug"], function* ({ input, userId }) {
      return yield* workspaceSlugSet(userId, input.workspaceId, input.slug);
    }),
    setPhoto: handle(hostedOperations["workspaces.setPhoto"], function* ({ input, userId }) {
      return yield* workspacePhotoSet(userId, input.workspaceId, input.photo);
    }),
    setExperiment: handle(
      hostedOperations["workspaces.setExperiment"],
      function* ({ input, userId }) {
        const { workspaceId, experiment, on } = input;

        if (!isExperiment(experiment) || !isWorkspaceExperiment(experiment)) {
          return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
        }

        const workspace = yield* managedWorkspace(userId, workspaceId);
        yield* hostedStoreOrUnavailable(
          setWorkspaceExperiment({ organizationId: workspace.id, experiment, on, by: userId }),
        );

        return { workspace: yield* answeredWorkspace(userId, workspace.id) };
      },
    ),
    setPullRequestFooter: handle(
      hostedOperations["workspaces.setPullRequestFooter"],
      function* ({ input, userId }) {
        return yield* workspacePullRequestFooterSet(userId, input.workspaceId);
      },
    ),
  });
}
