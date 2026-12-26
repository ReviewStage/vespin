import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView } from "./hosted-failure.js";

export const agentViewersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentViewersAnswerViewSchema = answerView(operationsContract.agentViewers.view);

export type AgentViewersAnswerView = typeof agentViewersAnswerViewSchema.Type;
