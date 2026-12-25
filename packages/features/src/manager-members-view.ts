import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { type ManagerMembersAnswer, managerServersSchema } from "./manager-members-wire.js";
import { taskAssigneeIdSchema } from "./task-wire.js";
import { andList } from "./words.js";

const managerMembersContract = operationsContract.managerMembers;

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
  makePublic: managerMembersContract.makePublic,
  handOver: managerMembersContract.handOver,
});

export type ManagerMemberFailure =
  (typeof MANAGER_MEMBER_FAILURE)[keyof typeof MANAGER_MEMBER_FAILURE];

export const managerMembersAnswerViewSchema = answerView(managerMembersContract.remove);

export type ManagerMembersAnswerView = typeof managerMembersAnswerViewSchema.Type;

export const managerServersAnswerViewSchema = answerView(managerMembersContract.allowServers);

export type ManagerServersAnswerView = typeof managerServersAnswerViewSchema.Type;

export type ManagerMemberWire = ManagerMembersAnswer["members"][number];

export interface ManagerAccess {
  readonly everyone: boolean;
  readonly people: readonly string[];
}

export const EVERYONE_ACCESS: ManagerAccess = { everyone: true, people: [] };

export function managerAccessAsked(privateTo: readonly string[] | undefined): ManagerAccess {
  return privateTo === undefined ? EVERYONE_ACCESS : { everyone: false, people: privateTo };
}

export function managerAccessSent({ everyone, people }: ManagerAccess): {
  readonly create: { readonly privateTo?: readonly string[] };
  readonly addAfter: readonly string[];
} {
  return everyone
    ? { create: {}, addAfter: people }
    : { create: { privateTo: people }, addAfter: [] };
}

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

export const MANAGER_SHARING_WORDS = {
  HEAD: "Sharing",
  ADD: "Add people",
  REMOVE: "Remove access",
  HAND_OVER: "Hand over",
  HANDING_OVER: "Handing over",
  READING: "Loading who has access",
  UNREAD: "Couldn't load who has access.",
} as const;

export function managerEveryoneWords(workspace: string): string {
  return `Everyone at ${workspace}`;
}

export function managerEveryoneCount(people: number): string {
  return people === 1 ? "1 person" : `${people} people`;
}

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

export function managerMadePrivateLine(others: readonly string[]): string {
  return `Only ${andList([...others, "you"])} will have access.`;
}

export function managerNotMadePublicNote(failure: ManagerMemberFailure): string {
  switch (failure) {
    case MANAGER_MEMBER_FAILURE.NOT_PERMITTED:
      return "You can't make this Manager public.";
    case MANAGER_MEMBER_FAILURE.NOT_FOUND:
      return "This Manager can't be found.";
    default:
      return "Couldn't make it public.";
  }
}

export function managerHandedOverLines(heir: string, onDevice: boolean): readonly string[] {
  return [
    `${heir} owns it.`,
    `It runs on ${heir}'s subscriptions and API keys.`,
    "You keep access.",
    ...(onDevice ? ["It moves to the cloud."] : []),
  ];
}

export function managerNotHandedOverNote(failure: ManagerMemberFailure): string {
  switch (failure) {
    case MANAGER_MEMBER_FAILURE.NOT_PERMITTED:
      return "Only the owner can hand it over.";
    case MANAGER_MEMBER_FAILURE.NOT_FOUND:
      return "This Manager or person can't be found.";
    default:
      return "Couldn't hand it over.";
  }
}

export function managerNotMadePrivateNote(failure: ManagerMemberFailure): string {
  switch (failure) {
    case MANAGER_MEMBER_FAILURE.NOT_PERMITTED:
      return "The person who started it left the workspace.";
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

  return heirName === undefined
    ? undefined
    : `${heirName} becomes the owner, and it runs on their subscriptions and API keys.`;
}
