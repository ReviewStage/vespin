import type { DatabaseServices } from "@repo/database/core/query";
import {
  type KeyRing,
  openWorkspaceVariable,
  sealWorkspaceVariable,
} from "@repo/database/models/provider-key-seal";
import {
  type ListedWorkspaceVariable,
  listWorkspaceVariables,
  type OpenedConfig,
  openWorkspaceConfigsFor,
  removeWorkspaceVariable,
  setWorkspaceVariables,
} from "@repo/database/models/workspace-environment-store";
import type {
  WorkspaceEnvironmentAnswer,
  WorkspaceVariable,
  WorkspaceVariablesSaveRequest,
} from "@repo/features/workspace-environment-wire";
import { DateTime, Effect, Redacted, Result, type Types } from "effect";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";

export interface WorkspaceVariableRef {
  readonly workspaceId: string;
  readonly name: string;
}

function wireVariable(
  ring: KeyRing | undefined,
  organizationId: string,
  row: ListedWorkspaceVariable,
): WorkspaceVariable {
  const opened =
    ring === undefined || row.config === undefined
      ? undefined
      : Result.getOrUndefined(
          openWorkspaceVariable(ring, { organizationId, name: row.name }, row.config),
        );

  const wire: Types.Mutable<WorkspaceVariable> = {
    name: row.name,
    secret: row.secret,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };

  if (opened !== undefined) wire.value = Redacted.value(opened);

  if (row.createdBy !== undefined) wire.createdBy = row.createdBy;

  if (row.updatedBy !== undefined) wire.updatedBy = row.updatedBy;

  return wire;
}

const environmentAnswer = Effect.fn("web/workspaceEnvironmentAnswer")(function* (
  ring: KeyRing | undefined,
  workspaceId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const listed = yield* hostedStoreOrUnavailable(listWorkspaceVariables(workspaceId));

  return { variables: listed.map((row) => wireVariable(ring, workspaceId, row)) };
});

export const listWorkspaceEnvironment = Effect.fn("web/listWorkspaceEnvironment")(function* (
  ring: KeyRing | undefined,
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  return yield* environmentAnswer(ring, workspace.id);
});

/**
 * Each config's value of the workspace, by its name, for the live read to
 * answer beside its rows: never a secret's, and none at all where no ring
 * is held. Note that the reader's membership stands in the very statement
 * that reads the values (`openWorkspaceConfigsFor`), since a held poll reads
 * them after its wait, so a member removed at any moment before is answered
 * none.
 */
export const workspaceConfigValues = Effect.fn("web/workspaceConfigValues")(function* (
  ring: KeyRing | undefined,
  userId: string,
  workspaceId: string,
): Effect.fn.Return<readonly OpenedConfig[], HostedRefusal, DatabaseServices> {
  if (ring === undefined) return [];

  return yield* hostedStoreOrUnavailable(openWorkspaceConfigsFor(ring, workspaceId, userId));
});

export const putWorkspaceVariable = Effect.fn("web/putWorkspaceVariable")(function* (
  ring: KeyRing,
  userId: string,
  variable: WorkspaceVariableRef,
  value: Redacted.Redacted<string>,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, variable.workspaceId);

  const sealed = sealWorkspaceVariable(
    ring,
    { organizationId: workspace.id, name: variable.name },
    value,
  );

  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    setWorkspaceVariables(workspace.id, [{ name: variable.name, sealed }], undefined, userId, now),
  );

  return yield* environmentAnswer(ring, workspace.id);
});

export const saveWorkspaceVariables = Effect.fn("web/saveWorkspaceVariables")(function* (
  ring: KeyRing,
  userId: string,
  request: WorkspaceVariablesSaveRequest,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, request.workspaceId);

  const variables = request.variables.map(({ name, value }) => ({
    name,
    sealed: sealWorkspaceVariable(
      ring,
      { organizationId: workspace.id, name },
      Redacted.make(value),
    ),
  }));

  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    setWorkspaceVariables(workspace.id, variables, request.secret, userId, now),
  );

  return yield* environmentAnswer(ring, workspace.id);
});

export const deleteWorkspaceVariable = Effect.fn("web/deleteWorkspaceVariable")(function* (
  ring: KeyRing | undefined,
  userId: string,
  variable: WorkspaceVariableRef,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, variable.workspaceId);
  yield* hostedStoreOrUnavailable(removeWorkspaceVariable(workspace.id, variable.name));

  return yield* environmentAnswer(ring, workspace.id);
});
