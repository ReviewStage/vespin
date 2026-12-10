import { runningAgentsOnDevices } from "@repo/database/models/agent-store";
import { workspaceMachinesOf } from "@repo/database/models/device-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { setWorkspacePullRequestFooter } from "@repo/database/models/workspace-preference-store";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace, listWorkspaces } from "@repo/database/models/workspace-store";
import { WORKSPACE_MACHINES_BOUNDS, WORKSPACE_MEMBERS_QUERY } from "@repo/features/workspace-wire";
import { isExperiment, isWorkspaceExperiment } from "@repo/settings";
import { Clock, Duration, Effect } from "effect";
import { ONLINE_WITHIN } from "../agents/machine-routing.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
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
  workspaceRename,
  workspaceSlugSet,
} from "./workspace-operations.js";

export interface WorkspacesProcedureSeams {
  resolveUserId: UserIdResolver;
  workspaces: WorkspaceSeams;
}

export function workspacesProcedures(seams: WorkspacesProcedureSeams) {
  const account = hosted.workspaces.use(accountMiddleware(seams.resolveUserId));

  return {
    list: account.list.effect(function* ({ context }) {
      yield* pluginWriteOrUnavailable(ensurePersonalWorkspace(context.userId, seams.workspaces));

      return { workspaces: yield* hostedStoreOrUnavailable(listWorkspaces(context.userId)) };
    }),
    create: account.create.effect(function* ({ context, input }) {
      return { workspace: yield* createdWorkspace(seams.workspaces, context.userId, input.name) };
    }),
    members: account.members.effect(function* ({ context, input }) {
      return yield* workspaceMembersRead(
        context.userId,
        input[WORKSPACE_MEMBERS_QUERY.WORKSPACE_ID],
      );
    }),
    machines: account.machines.effect(function* ({ context, input }) {
      const workspace = yield* answeredWorkspace(context.userId, input.workspaceId);

      const listenedSince = new Date(
        (yield* Clock.currentTimeMillis) - Duration.toMillis(ONLINE_WITHIN),
      );

      const machines = yield* hostedStoreOrUnavailable(
        workspaceMachinesOf(context.userId, workspace.id, listenedSince, input.userId),
      );

      const running = yield* hostedStoreOrUnavailable(
        runningAgentsOnDevices(
          context.userId,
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
    removeMember: account.removeMember.effect(function* ({ context, input }) {
      return yield* workspaceMemberRemove(context.userId, input.workspaceId, input.userId);
    }),
    changeRole: account.changeRole.effect(function* ({ context, input }) {
      return yield* workspaceMemberRoleChange(
        context.userId,
        input.workspaceId,
        input.userId,
        input.role,
      );
    }),
    transfer: account.transfer.effect(function* ({ context, input }) {
      return yield* workspaceTransfer(context.userId, input.workspaceId, input.userId);
    }),
    leave: account.leave.effect(function* ({ context, input }) {
      return yield* workspaceLeave(context.userId, input.workspaceId);
    }),
    delete: account.delete.effect(function* ({ context, input }) {
      return yield* workspaceDelete(context.userId, input.workspaceId, input.ifAlone === true);
    }),
    rename: account.rename.effect(function* ({ context, input }) {
      return yield* workspaceRename(context.userId, input.workspaceId, input.name);
    }),
    setSlug: account.setSlug.effect(function* ({ context, input }) {
      return yield* workspaceSlugSet(context.userId, input.workspaceId, input.slug);
    }),
    setPhoto: account.setPhoto.effect(function* ({ context, input }) {
      return yield* workspacePhotoSet(context.userId, input.workspaceId, input.photo);
    }),
    setExperiment: account.setExperiment.effect(function* ({ context, input }) {
      const { userId } = context;
      const { workspaceId, experiment, on } = input;

      if (!isExperiment(experiment) || !isWorkspaceExperiment(experiment)) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const workspace = yield* managedWorkspace(userId, workspaceId);
      yield* hostedStoreOrUnavailable(
        setWorkspaceExperiment({ organizationId: workspace.id, experiment, on, by: userId }),
      );

      return { workspace: yield* answeredWorkspace(userId, workspace.id) };
    }),
    setPullRequestFooter: account.setPullRequestFooter.effect(function* ({ context, input }) {
      const { userId } = context;
      const workspace = yield* managedWorkspace(userId, input.workspaceId);
      const now = new Date(yield* Clock.currentTimeMillis);
      yield* hostedStoreOrUnavailable(
        setWorkspacePullRequestFooter({
          organizationId: workspace.id,
          on: input.on,
          changedBy: userId,
          now,
        }),
      );

      return { workspace: yield* answeredWorkspace(userId, workspace.id) };
    }),
  };
}
