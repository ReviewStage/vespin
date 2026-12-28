import { Schema as EffectSchema } from "effect";
import { closedToSome, MANAGER_ROLE } from "./agent-wire.js";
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

export function managerSharedToggled(
  privateTo: readonly string[] | undefined,
  userId: string,
): readonly string[] {
  const people = privateTo ?? [];

  return people.includes(userId) ? people.filter((each) => each !== userId) : [...people, userId];
}

export const MANAGER_MEMBERS_WORDS = {
  OWNER: "Owner",
  MEMBER: "Member",
  LEAVE: "Leave",
  LEAVING: "Leaving",
  LAST_MEMBER: "You're the last member. It will be archived, and nobody can open it again.",
  READING: "Loading members",
  UNREAD: "Couldn't load members.",
} as const;

export const MANAGER_SHARING_WORDS = {
  HEAD: "Sharing",
  ACCESS: "Access",
  ADD: "Add people",
  SEARCH: "Search people",
  REMOVE: "Remove access",
  HAND_OVER: "Hand over",
  HANDING_OVER: "Handing over",
  READING: "Loading who has access",
  UNREAD: "Couldn't load who has access.",
  ONLY_YOU: "Only you",
  LIMITED: "Limited access",
} as const;

export function managerIsOnlyYours(agent: {
  readonly managerRole?: string | null | undefined;
}): boolean {
  return agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;
}

export function managerLockWords(agent: Parameters<typeof closedToSome>[0]): string | undefined {
  if (!closedToSome(agent)) return undefined;

  return managerIsOnlyYours(agent) ? MANAGER_SHARING_WORDS.ONLY_YOU : MANAGER_SHARING_WORDS.LIMITED;
}

export function managerSharedWithCount(people: number): string {
  return people === 1 ? MANAGER_SHARING_WORDS.ONLY_YOU : managerEveryoneCount(people);
}

export function managerEveryoneWords(workspace: string): string {
  return `Everyone in ${workspace}`;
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
} as const;

export function managerPrivateToWords(others: readonly string[]): string {
  return andList([MANAGER_SHARING_WORDS.ONLY_YOU, ...others]);
}

export function managerNotMadePublicNote(failure: ManagerMemberFailure): string {
  switch (failure) {
    case MANAGER_MEMBER_FAILURE.NOT_PERMITTED:
      return "You can't share this manager with everyone.";
    case MANAGER_MEMBER_FAILURE.NOT_FOUND:
      return "This Manager can't be found.";
    default:
      return "Couldn't share it with everyone.";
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
      return "Couldn't remove everyone's access.";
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
