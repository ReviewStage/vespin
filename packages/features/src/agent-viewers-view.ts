import { Schema as EffectSchema } from "effect";
import { agentViewersContract } from "./contract/agent-viewers.js";
import { answerView } from "./hosted-failure.js";

export const agentViewersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentViewersAnswerViewSchema = answerView(agentViewersContract.view);

export type AgentViewersAnswerView = typeof agentViewersAnswerViewSchema.Type;
