import type { TaskFollowerWire } from "@repo/wire";
import { FOLLOWER_CALL_FAILURE, type FollowerCallFailure } from "./tasks-view.js";

export const FOLLOWING_FACES = 4;

export const FOLLOWING_WORDS = {
  CHIP: "Followers",
  FOLLOWING: "Following",
  FOLLOW: "Follow",
  UNFOLLOW: "Unfollow",
  YOU: "You",
  ADD_FOLLOWER: "Add a follower",
  SEARCH: "Add or remove followers",
  NO_MATCH: "No one matches",
  NO_FOLLOWERS: "No followers",
  ASSIGNEE: "Assignee",
  FOLLOWER: "Following",
  MACHINES: "Let agents here use my machines",
  NONE_SET_UP: "None set up",
  ASSIGNEE_STAYS: "You're the assignee",
  ONLINE: "Online",
  OFFLINE: "Offline",
} as const;

export interface FollowersView {
  readonly followers: readonly TaskFollowerWire[];
  readonly reader: TaskFollowerWire | undefined;
  readonly chipWords: string;
}

export function followersView(
  followers: readonly TaskFollowerWire[],
  readerId: string | undefined,
): FollowersView {
  const reader = followers.find((each) => each.userId === readerId);
  const others = followers.filter((each) => each !== reader);

  return {
    followers: reader === undefined ? others : [reader, ...others],
    reader,
    chipWords: reader === undefined ? FOLLOWING_WORDS.FOLLOW : FOLLOWING_WORDS.FOLLOWING,
  };
}

export function followerRoleWords(follower: TaskFollowerWire): string {
  return follower.assignee ? FOLLOWING_WORDS.ASSIGNEE : FOLLOWING_WORDS.FOLLOWER;
}

export function followerMachinesSentence(follower: TaskFollowerWire, whose: string): string {
  return follower.machines
    ? `Agents on this task may run commands on ${whose} machines.`
    : `Agents on this task may not run commands on ${whose} machines.`;
}

export function followerRefusedNote(failure: FollowerCallFailure): string {
  switch (failure) {
    case FOLLOWER_CALL_FAILURE.NOT_PERMITTED:
      return "The assignee keeps following their task while assigned.";
    case FOLLOWER_CALL_FAILURE.NOT_FOUND:
      return "This task can't be followed. It may be gone, or Following is off for its workspace.";
    default:
      return "Following could not be changed. Try again.";
  }
}
