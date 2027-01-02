import { agentVariablesSaveRequestSchema } from "@repo/wire/agent-environment";
import { workspaceVariableNameSchema } from "@repo/wire/workspace-environment";
import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView, failureSetOf } from "./hosted-failure.js";

export const agentEnvironmentParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentVariablesSaveParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentVariablesSaveRequestSchema.fields,
});

export const agentVariableDeleteParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  name: workspaceVariableNameSchema,
});

export const AGENT_ENVIRONMENT_FAILURE = failureSetOf(operationsContract.agentEnvironment);

export const agentEnvironmentAnswerViewSchema = answerView(
  operationsContract.agentEnvironment.list,
);

export type AgentEnvironmentAnswerView = typeof agentEnvironmentAnswerViewSchema.Type;

export const MANAGER_VARIABLES_WORDS = {
  SECRET_DETAIL: "Its value is hidden once it's saved. The Manager still gets it.",
  CONFIG_DETAIL: "Its value stays visible to everyone with access to this Manager.",
  SEAL_BODY:
    "Its value will be hidden from everyone with access, for good. The Manager still gets it.",
  UNSAVED: "The variables weren't saved.",
  UNDELETED: "The variable wasn't deleted.",
} as const;

export function agentVariablesRefusedWords(
  refused: Extract<AgentEnvironmentAnswerView, { readonly failure: string }>,
  otherwise: string,
): string {
  switch (refused.failure) {
    case AGENT_ENVIRONMENT_FAILURE.NOT_FOUND:
      return "This Manager can't be found. It may be gone.";
    default:
      return otherwise;
  }
}
