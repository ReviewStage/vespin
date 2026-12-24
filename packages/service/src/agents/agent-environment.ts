import type { DatabaseServices } from "@repo/database/core/query";
import {
  listAgentVariables,
  removeAgentVariable,
  setAgentVariables,
} from "@repo/database/models/agent-environment-store";
import {
  type KeyRing,
  openAgentVariable,
  sealAgentVariable,
} from "@repo/database/models/provider-key-seal";
import type { AgentVariablesSaveRequest } from "@repo/features/agent-environment-wire";
import type { WorkspaceEnvironmentAnswer } from "@repo/features/workspace-environment-wire";
import { DateTime, Effect, Redacted } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { wireVariable } from "../workspace-environment/workspace-environment.js";
import { visibleManager } from "./manager-members.js";

export const listAgentEnvironment = Effect.fn("web/listAgentEnvironment")(function* (
  ring: KeyRing | undefined,
  userId: string,
  managerId: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const { organizationId } = yield* visibleManager(userId, managerId);
  const listed = yield* hostedStoreOrUnavailable(listAgentVariables(userId, managerId));

  return {
    variables: listed.map((row) =>
      wireVariable(ring, row, (held, name, sealed) =>
        openAgentVariable(held, { organizationId, agentId: managerId, name }, sealed),
      ),
    ),
  };
});

export const saveAgentVariables = Effect.fn("web/saveAgentVariables")(function* (
  ring: KeyRing,
  userId: string,
  managerId: string,
  request: AgentVariablesSaveRequest,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  const { organizationId } = yield* visibleManager(userId, managerId);

  const variables = request.variables.map(({ name, value }) => ({
    name,
    sealed: sealAgentVariable(
      ring,
      { organizationId, agentId: managerId, name },
      Redacted.make(value),
    ),
  }));

  const now = yield* DateTime.nowAsDate;

  const saved = yield* hostedStoreOrUnavailable(
    setAgentVariables(userId, managerId, variables, request.secret, now),
  );

  if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return yield* listAgentEnvironment(ring, userId, managerId);
});

export const deleteAgentVariable = Effect.fn("web/deleteAgentVariable")(function* (
  ring: KeyRing | undefined,
  userId: string,
  managerId: string,
  name: string,
): Effect.fn.Return<WorkspaceEnvironmentAnswer, HostedRefusal, DatabaseServices> {
  if (!(yield* hostedStoreOrUnavailable(removeAgentVariable(userId, managerId, name)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return yield* listAgentEnvironment(ring, userId, managerId);
});
