import { Schema as EffectSchema } from "effect";
import { agentVariablesSaveRequestSchema } from "./agent-environment-wire.js";
import { agentEnvironmentContract } from "./contract/agent-environment.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { workspaceVariableNameSchema } from "./workspace-environment-wire.js";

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

export const AGENT_ENVIRONMENT_FAILURE = failureSetOf(agentEnvironmentContract);

export const agentEnvironmentAnswerViewSchema = answerView(agentEnvironmentContract.list);

export type AgentEnvironmentAnswerView = typeof agentEnvironmentAnswerViewSchema.Type;

export const agentVariablesSaveAnswerViewSchema = answerView(agentEnvironmentContract.save);

export type AgentVariablesSaveAnswerView = typeof agentVariablesSaveAnswerViewSchema.Type;

export function agentVariablesRefusedWords(
  refused: Extract<AgentVariablesSaveAnswerView, { readonly failure: string }>,
  otherwise: string,
): string {
  switch (refused.failure) {
    case AGENT_ENVIRONMENT_FAILURE.SECRET_NOT_REDACTABLE:
      return refused.message ?? otherwise;
    case AGENT_ENVIRONMENT_FAILURE.NOT_FOUND:
      return "This Manager can't be found. It may be gone.";
    default:
      return otherwise;
  }
}
