import { WORKSPACE_ROLE, type WorkspaceMember } from "@repo/features/workspace-wire";
import { CHARLES_PORTRAIT, DEAN_PORTRAIT } from "./portraits.js";

interface LivedInPerson {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly role: WorkspaceMember["role"];
  readonly pictureUrl: string;
  readonly githubLogin: string;
}

export const LIVED_IN_PEOPLE = {
  DEAN: {
    userId: "user-ada",
    name: "Dean Stratakos",
    email: "dean@example.com",
    role: WORKSPACE_ROLE.ADMIN,
    pictureUrl: DEAN_PORTRAIT,
    githubLogin: "dastratakos",
  },
  CHARLES: {
    userId: "user-charles",
    name: "Charles Pan",
    email: "charles@example.com",
    role: WORKSPACE_ROLE.OWNER,
    pictureUrl: CHARLES_PORTRAIT,
    githubLogin: "charleslpan",
  },
} as const satisfies Record<string, LivedInPerson>;

export type LivedInPersonKey = keyof typeof LIVED_IN_PEOPLE;

export function refOf(key: LivedInPersonKey) {
  const { userId, name } = LIVED_IN_PEOPLE[key];

  return { userId, name };
}

export const LIVED_IN_ME = LIVED_IN_PEOPLE.DEAN;

export const LIVED_IN_MEMBERS: readonly WorkspaceMember[] = [
  LIVED_IN_PEOPLE.CHARLES,
  LIVED_IN_PEOPLE.DEAN,
].map(({ userId, name, email, role, pictureUrl }) => ({ userId, name, email, role, pictureUrl }));

export function exampleEmailOf(name: string): string {
  return `${name.split(" ")[0]?.toLowerCase() ?? ""}@example.com`;
}
