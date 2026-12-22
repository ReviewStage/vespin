import { NAMED_SECRET_MIN_LENGTH, scrubsAsNamedSecret } from "@repo/agent-runner/secret-scrub";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type ListedAgentVariable,
  listAgentVariables,
  removeAgentVariable,
  setAgentVariables,
} from "@repo/database/models/agent-environment-store";
import { type KeyRing, sealAgentVariable } from "@repo/database/models/provider-key-seal";
import type { AgentVariablesSaveRequest } from "@repo/features/agent-environment-wire";
import type {
  WorkspaceEnvironmentAnswer,
  WorkspaceVariable,
} from "@repo/features/workspace-environment-wire";
import { DateTime, Effect, Redacted } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  secretNotRedactable,
} from "../http/http-effect.js";
import { privateManager } from "./manager-members.js";

function memberRef(userId: string | null, name: string | null) {
  return userId === null || name === null ? undefined : { userId, name };
}

function wireVariable(row: ListedAgentVariable): WorkspaceVariable {
  const createdBy = memberRef(row.createdById, row.createdByName);
  const updatedBy = memberRef(row.updatedById, row.updatedByName);

  return {
    name: row.name,
    secret: true,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    ...(createdBy === undefined ? undefined : { createdBy }),
    ...(updatedBy === undefined ? undefined : { updatedBy }),
  };
}

export const listAgentEnvironment = Effect.fn("web/listAgentEnvironment")(function* (
  userId: string,
  managerId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  yield* privateManager(userId, managerId);
  const listed = yield* hostedStoreOrUnavailable(listAgentVariables(userId, managerId));

  return { variables: listed.map(wireVariable) };
});

export const saveAgentVariables = Effect.fn("web/saveAgentVariables")(function* (
  ring: KeyRing,
  userId: string,
  managerId: string,
  request: AgentVariablesSaveRequest,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const { organizationId } = yield* privateManager(userId, managerId);

  const unredacted = request.variables.find(({ value }) => !scrubsAsNamedSecret(value));

  if (unredacted !== undefined) {
    return yield* Effect.fail(
      secretNotRedactable(
        `${unredacted.name} wasn't saved. Use at least ${NAMED_SECRET_MIN_LENGTH} characters, with a number or a symbol other than _, so it can be hidden in transcripts.`,
      ),
    );
  }

  const variables = request.variables.map(({ name, value }) => ({
    name,
    sealed: sealAgentVariable(
      ring,
      { organizationId, agentId: managerId, name },
      Redacted.make(value),
    ),
  }));

  const now = yield* DateTime.nowAsDate;

  if (!(yield* hostedStoreOrUnavailable(setAgentVariables(userId, managerId, variables, now)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return yield* listAgentEnvironment(userId, managerId);
});

export const deleteAgentVariable = Effect.fn("web/deleteAgentVariable")(function* (
  userId: string,
  managerId: string,
  name: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  if (!(yield* hostedStoreOrUnavailable(removeAgentVariable(userId, managerId, name)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return yield* listAgentEnvironment(userId, managerId);
});
