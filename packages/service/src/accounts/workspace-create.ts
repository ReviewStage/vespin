import type { StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { createWorkspace, ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { type Cause, Context, Effect } from "effect";
import { chiefOfStaffEnsured } from "../agents/chief-of-staff.js";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { workspaceAs } from "./workspace-access.js";

export class WorkspacePlugin extends Context.Service<WorkspacePlugin, WorkspaceSeams>()(
  "WorkspacePlugin",
) {}

export function pluginWriteOrUnavailable<A, R>(
  effect: Effect.Effect<A, StoreFailure | Cause.UnknownError, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return Effect.catchTag(
    effect,
    "UnknownError",
    () =>
      Effect.andThen(
        Effect.logWarning("Workspace not made: UnknownError"),
        Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
      ),
    (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
  );
}

export const createdWorkspace = Effect.fn("web/createdWorkspace")(function* (
  seams: WorkspaceSeams,
  userId: string,
  name: string,
) {
  yield* pluginWriteOrUnavailable(ensurePersonalWorkspace(userId, seams));
  const organizationId = yield* pluginWriteOrUnavailable(createWorkspace(userId, name, seams));
  yield* chiefOfStaffEnsured({ userId, workspaceId: organizationId });
  yield* recordServerEvent(
    SERVER_EVENT.WORKSPACE_CREATE,
    { userId, workspaceId: organizationId },
    {},
  );

  const db = yield* memberDb(userId);

  return (yield* workspaceAs(db, organizationId, WORKSPACE_ROLE.MEMBER)).workspace;
});
