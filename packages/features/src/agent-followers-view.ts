import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { taskAssigneeIdSchema } from "./task-wire.js";

export const agentFollowersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentFollowerMachinesParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  machines: EffectSchema.Boolean,
});

export const agentFollowerParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export const AGENT_FOLLOWER_FAILURE = failureSetOf(operationsContract.agentFollowers);

export type AgentFollowerFailure =
  (typeof AGENT_FOLLOWER_FAILURE)[keyof typeof AGENT_FOLLOWER_FAILURE];

export const agentFollowersAnswerViewSchema = answerView(
  operationsContract.agentFollowers.unfollow,
);

export type AgentFollowersAnswerView = typeof agentFollowersAnswerViewSchema.Type;

export const MANAGER_PEOPLE_WORDS = {
  ADD: "Add person",
  OWNER_MACHINES: "Always on for the Manager's owner",
  MACHINES_UNREAD: "Couldn't load whether agents here may use your machines.",
} as const;

export function managerFollowerRefusedNote(failure: AgentFollowerFailure): string {
  switch (failure) {
    case AGENT_FOLLOWER_FAILURE.NOT_PERMITTED:
      return "The owner always follows their Manager, with their machines on.";
    case AGENT_FOLLOWER_FAILURE.NOT_FOUND:
      return "This Manager can't be followed. It may be gone.";
    default:
      return "Couldn't change the followers.";
  }
}
