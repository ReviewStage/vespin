import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";

export const LIVED_IN_WORKSPACE_ID = "workspace-harbor";

export const LIVED_IN_SLUG = "harbor";

export const LIVED_IN_ORG = "harbor-hq";

export const LIVED_IN_REPOSITORY = {
  WEB: `${LIVED_IN_ORG}/web`,
  IOS: `${LIVED_IN_ORG}/ios`,
  API: `${LIVED_IN_ORG}/api`,
} as const;

function portrait(file: string): string {
  return new URL(`./lived-in-portraits/${file}.webp`, import.meta.url).href;
}

interface LivedInPerson {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly role: WorkspaceMember["role"];
  readonly pictureUrl: string;
}

function person(
  userId: string,
  name: string,
  file: string,
  role: WorkspaceMember["role"],
): LivedInPerson {
  const first = name.split(" ")[0]?.toLowerCase() ?? userId;

  return { userId, name, email: `${first}@harbor.example`, role, pictureUrl: portrait(file) };
}

export const LIVED_IN_PEOPLE = {
  NORA: person("user-ada", "Nora Lin", "nora-lin", WORKSPACE_ROLE.OWNER),
  MARCUS: person("user-marcus", "Marcus Bell", "marcus-bell", WORKSPACE_ROLE.ADMIN),
  PRIYA: person("user-priya-nair", "Priya Nair", "priya-nair", WORKSPACE_ROLE.MEMBER),
  OWEN: person("user-owen", "Owen Fischer", "owen-fischer", WORKSPACE_ROLE.MEMBER),
  ELENA: person("user-elena", "Elena Ortiz", "elena-ortiz", WORKSPACE_ROLE.ADMIN),
  SAMI: person("user-sami", "Sami Haddad", "sami-haddad", WORKSPACE_ROLE.MEMBER),
  RUTH: person("user-ruth", "Ruth Calloway", "ruth-calloway", WORKSPACE_ROLE.MEMBER),
  PAOLO: person("user-paolo", "Paolo Santos", "paolo-santos", WORKSPACE_ROLE.MEMBER),
} as const satisfies Record<string, LivedInPerson>;

export type LivedInPersonKey = keyof typeof LIVED_IN_PEOPLE;

export function refOf(key: LivedInPersonKey) {
  const { userId, name } = LIVED_IN_PEOPLE[key];

  return { userId, name };
}

export const LIVED_IN_ME = LIVED_IN_PEOPLE.NORA;

export const LIVED_IN_MEMBERS: readonly WorkspaceMember[] = Object.values(LIVED_IN_PEOPLE).map(
  ({ userId, name, email, role, pictureUrl }) => ({ userId, name, email, role, pictureUrl }),
);

export const LIVED_IN_WORKSPACE: Workspace = {
  id: LIVED_IN_WORKSPACE_ID,
  name: "Harbor",
  slug: LIVED_IN_SLUG,
  role: WORKSPACE_ROLE.OWNER,
  github: { login: LIVED_IN_ORG, active: true },
  memberCount: LIVED_IN_MEMBERS.length,
  experiments: [],
};
