import { type DatabaseServices, inReadSnapshot } from "@repo/database/core/query";
import type { MemberDatabase, WorkspaceDatabase } from "@repo/database/core/scoped-db";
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
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { DateTime, Effect, Redacted, Result, type Types } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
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
  db: WorkspaceDatabase,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const { userId, workspace } = db;

  const variables = Effect.flatMap(
    ring === undefined ? Effect.succeed([]) : openWorkspaceConfigsFor(ring, db, workspace.id),
    (configs) =>
      workspaceEnvironmentServed.read(
        { userId, input: { workspaceId: workspace.id } },
        { configs },
      ),
  );

  return { variables: yield* hostedStoreOrUnavailable(inReadSnapshot(variables)) };
});

export const listWorkspaceEnvironment = Effect.fn("web/listWorkspaceEnvironment")(function* (
  ring: KeyRing | undefined,
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return yield* environmentAnswer(ring, scoped);
});

export const putWorkspaceVariable = Effect.fn("web/putWorkspaceVariable")(function* (
  ring: KeyRing,
  db: MemberDatabase,
  variable: WorkspaceVariableRef,
  value: Redacted.Redacted<string>,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, variable.workspaceId, WORKSPACE_ROLE.ADMIN);

  const sealed = sealWorkspaceVariable(
    ring,
    { organizationId: scoped.workspace.id, name: variable.name },
    value,
  );

  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    setWorkspaceVariables(scoped, [{ name: variable.name, sealed }], undefined, now),
  );

  return yield* environmentAnswer(ring, scoped);
});

export const saveWorkspaceVariables = Effect.fn("web/saveWorkspaceVariables")(function* (
  ring: KeyRing,
  db: MemberDatabase,
  request: WorkspaceVariablesSaveRequest,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, request.workspaceId, WORKSPACE_ROLE.ADMIN);

  const variables = request.variables.map(({ name, value }) => ({
    name,
    sealed: sealWorkspaceVariable(
      ring,
      { organizationId: scoped.workspace.id, name },
      Redacted.make(value),
    ),
  }));

  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(setWorkspaceVariables(scoped, variables, request.secret, now));

  return yield* environmentAnswer(ring, scoped);
});

export const deleteWorkspaceVariable = Effect.fn("web/deleteWorkspaceVariable")(function* (
  ring: KeyRing | undefined,
  db: MemberDatabase,
  variable: WorkspaceVariableRef,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, variable.workspaceId, WORKSPACE_ROLE.ADMIN);
  yield* hostedStoreOrUnavailable(removeWorkspaceVariable(scoped, variable.name));

  return yield* environmentAnswer(ring, scoped);
});
