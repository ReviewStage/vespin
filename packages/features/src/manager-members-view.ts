import { Schema as EffectSchema } from "effect";
import { managerMembersContract } from "./contract/manager-members.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import type { ManagerMembersAnswer } from "./manager-members-wire.js";
import { taskAssigneeIdSchema } from "./task-wire.js";

export const managerMembersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const managerMemberParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export const MANAGER_MEMBER_FAILURE = failureSetOf({
  list: managerMembersContract.list,
  add: managerMembersContract.add,
  remove: managerMembersContract.remove,
});

export type ManagerMemberFailure =
  (typeof MANAGER_MEMBER_FAILURE)[keyof typeof MANAGER_MEMBER_FAILURE];

export const managerMembersAnswerViewSchema = answerView(managerMembersContract.remove);

export type ManagerMembersAnswerView = typeof managerMembersAnswerViewSchema.Type;

export type ManagerMemberWire = ManagerMembersAnswer["members"][number];

export const MANAGER_MEMBERS_WORDS = {
  HEAD: "Members",
  OWNER: "Owner",
  MEMBER: "Member",
  PAID_BY: "Paid by",
  REMOVE: "Remove",
  LEAVE: "Leave",
  LEAVING: "Leaving",
  LAST_MEMBER: "You're the last member. It will be archived, and nobody can open it again.",
  READING: "Loading members",
  UNREAD: "Couldn't load members.",
} as const;

export function managerMemberRefusedNote(failure: ManagerMemberFailure): string {
  switch (failure) {
    case MANAGER_MEMBER_FAILURE.NOT_PERMITTED:
      return "The owner can't be removed.";
    case MANAGER_MEMBER_FAILURE.NOT_FOUND:
      return "This Manager or person can't be found.";
    default:
      return "Couldn't change the members.";
  }
}

export function managerHeir(
  members: readonly ManagerMemberWire[],
  leaverId: string,
): ManagerMemberWire | undefined {
  const leaver = members.find((member) => member.userId === leaverId);

  return leaver?.owner === true ? members.find((member) => member.userId !== leaverId) : undefined;
}
