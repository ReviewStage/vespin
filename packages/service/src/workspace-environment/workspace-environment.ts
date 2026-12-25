import { type DatabaseServices, inReadSnapshot } from "@repo/database/core/query";
import {
  type KeyRing,
  type openWorkspaceVariable,
  type SealedWorkspaceVariable,
  sealWorkspaceVariable,
} from "@repo/database/models/provider-key-seal";
import {
  type ListedWorkspaceVariable,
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
import { workspaceEnvironmentServed } from "../live/reads/workspace-environment.js";

export interface WorkspaceVariableRef {
  readonly workspaceId: string;
  readonly name: string;
}

type VariableOpened = (
  ring: KeyRing,
  name: string,
  sealed: SealedWorkspaceVariable,
) => ReturnType<typeof openWorkspaceVariable>;

export function wireVariable(
  ring: KeyRing | undefined,
  row: ListedWorkspaceVariable,
  open: VariableOpened,
): WorkspaceVariable {
  const opened =
    ring === undefined || row.config === undefined
      ? undefined
      : Result.getOrUndefined(open(ring, row.name, row.config));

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
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const variables = Effect.flatMap(
    ring === undefined ? Effect.succeed([]) : openWorkspaceConfigsFor(ring, workspaceId, userId),
    (configs) => workspaceEnvironmentServed.read({ userId, input: { workspaceId } }, { configs }),
  );

  return { variables: yield* hostedStoreOrUnavailable(inReadSnapshot(variables)) };
});

export const listWorkspaceEnvironment = Effect.fn("web/listWorkspaceEnvironment")(function* (
  ring: KeyRing | undefined,
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  return yield* environmentAnswer(ring, userId, workspace.id);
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

  return yield* environmentAnswer(ring, userId, workspace.id);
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

  return yield* environmentAnswer(ring, userId, workspace.id);
});

export const deleteWorkspaceVariable = Effect.fn("web/deleteWorkspaceVariable")(function* (
  ring: KeyRing | undefined,
  userId: string,
  variable: WorkspaceVariableRef,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, variable.workspaceId);
  yield* hostedStoreOrUnavailable(removeWorkspaceVariable(workspace.id, variable.name));

  return yield* environmentAnswer(ring, userId, workspace.id);
});
