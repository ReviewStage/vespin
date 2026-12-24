import { Schema as EffectSchema } from "effect";
import type { AgentFollowerWire } from "./agent-followers-wire.js";
import { agentFollowersContract } from "./contract/agent-followers.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { FOLLOWING_WORDS } from "./task-followers-model.js";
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

export const AGENT_FOLLOWER_FAILURE = failureSetOf(agentFollowersContract);

export type AgentFollowerFailure =
  (typeof AGENT_FOLLOWER_FAILURE)[keyof typeof AGENT_FOLLOWER_FAILURE];

export const agentFollowersAnswerViewSchema = answerView(agentFollowersContract.unfollow);

export type AgentFollowersAnswerView = typeof agentFollowersAnswerViewSchema.Type;

export const MANAGER_PEOPLE_WORDS = {
  HEAD: "Followers",
  CAPTION: "This Manager and its agents may use the machines of anyone here who lets them.",
  ADD: "Add person",
  SEARCH: "Find a person",
  OWNER: "Owner",
  REMOVE: "Remove",
  OWNER_MACHINES: "Always on for the Manager's owner",
  READING: "Loading followers",
  UNREAD: "Couldn't load followers.",
  MACHINES_UNREAD: "Couldn't load whether agents here may use your machines.",
} as const;

export function managerFollowerRole(follower: AgentFollowerWire): string {
  return follower.owner ? MANAGER_PEOPLE_WORDS.OWNER : FOLLOWING_WORDS.FOLLOWER;
}

export function managerFollowerMachinesSentence(
  follower: AgentFollowerWire,
  whose: string,
): string {
  return follower.machines
    ? `This Manager may use ${whose} machines for terminal commands and computer use.`
    : `This Manager may not use ${whose} machines for terminal commands or computer use.`;
}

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
