import { Schema as EffectSchema } from "effect";
import { managerMembersContract } from "./contract/manager-members.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { type ManagerMembersAnswer, managerServersSchema } from "./manager-members-wire.js";
import { taskAssigneeIdSchema } from "./task-wire.js";
import { andList } from "./words.js";

export const managerMembersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const managerMemberParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export const managerServersParamsSchema = EffectSchema.Struct({
  ...managerMembersParamsSchema.fields,
  ...managerServersSchema.fields,
});

export const MANAGER_MEMBER_FAILURE = failureSetOf({
  list: managerMembersContract.list,
  add: managerMembersContract.add,
  remove: managerMembersContract.remove,
  makePrivate: managerMembersContract.makePrivate,
});

export type ManagerMemberFailure =
  (typeof MANAGER_MEMBER_FAILURE)[keyof typeof MANAGER_MEMBER_FAILURE];

export const managerMembersAnswerViewSchema = answerView(managerMembersContract.remove);

export type ManagerMembersAnswerView = typeof managerMembersAnswerViewSchema.Type;

export const managerServersAnswerViewSchema = answerView(managerMembersContract.allowServers);

export type ManagerServersAnswerView = typeof managerServersAnswerViewSchema.Type;

export type ManagerMemberWire = ManagerMembersAnswer["members"][number];

export const MANAGER_MEMBERS_WORDS = {
  HEAD: "Members",
  OWNER: "Owner",
  MEMBER: "Member",
  REMOVE: "Remove",
  LEAVE: "Leave",
  LEAVING: "Leaving",
  LAST_MEMBER: "You're the last member. It will be archived, and nobody can open it again.",
  READING: "Loading members",
  UNREAD: "Couldn't load members.",
} as const;

export const MANAGER_CONNECTIONS_WORDS = {
  HEAD: "Connections",
  CONNECTIONS: "connections",
  NONE: "No connections",
  LOCKED: "Only the owner can change this.",
  READING: "Loading connections",
  UNREAD: "Couldn't load connections.",
  UNSAVED: "Couldn't change the connections.",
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

export const MANAGER_VISIBILITY_WORDS = {
  LABEL: "Visibility",
  PUBLIC: "Public",
  PRIVATE: "Private",
  MAKE: "Make private",
  MAKING: "Making private",
} as const;

export function managerPrivateToWords(others: readonly string[]): string {
  return `Private to ${andList(["you", ...others])}`;
}

export function managerMadePrivateLines(starter: string | undefined): readonly string[] {
  return [
    `Only ${starter === undefined ? "you" : `${starter} and you`} can open it and its tasks.`,
    starter === undefined ? "You own it and pay for it." : `${starter} owns it and pays for it.`,
    "Everyone else is unassigned, and links to other tasks are removed.",
    "It can't be made public again.",
  ];
}

export function managerNotMadePrivateNote(failure: ManagerMemberFailure): string {
  switch (failure) {
    case MANAGER_MEMBER_FAILURE.NOT_PERMITTED:
      return "It's on Slack, or the person who started it left the workspace.";
    case MANAGER_MEMBER_FAILURE.NOT_FOUND:
      return "This Manager can't be found.";
    default:
      return "Couldn't make it private.";
  }
}

export function managerHeir(
  members: readonly ManagerMemberWire[],
  leaverId: string,
): ManagerMemberWire | undefined {
  const leaver = members.find((member) => member.userId === leaverId);

  return leaver?.owner === true ? members.find((member) => member.userId !== leaverId) : undefined;
}

export function managerLeaveLine(
  members: readonly ManagerMemberWire[],
  heirName: string | undefined,
): string | undefined {
  if (members.length === 1) return MANAGER_MEMBERS_WORDS.LAST_MEMBER;

  return heirName === undefined ? undefined : `${heirName} becomes the owner and pays for it.`;
}
