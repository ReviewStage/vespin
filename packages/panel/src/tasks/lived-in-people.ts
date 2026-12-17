import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";

export const LIVED_IN_WORKSPACE_ID = "workspace-stage";

const LIVED_IN_SLUG = "stage";

const LIVED_IN_ORG = "ReviewStage";

export const LIVED_IN_REPOSITORY = {
  VESPIN: `${LIVED_IN_ORG}/vespin`,
} as const;

const LIVED_IN_LOGO = new URL("./lived-in-stage-logo.webp", import.meta.url).href;

function githubAvatar(githubId: number): string {
  return `https://avatars.githubusercontent.com/u/${githubId}?v=4`;
}

interface LivedInPerson {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly role: WorkspaceMember["role"];
  readonly pictureUrl: string;
}

const LIVED_IN_PEOPLE = {
  DEAN: {
    userId: "user-ada",
    name: "Dean Stratakos",
    email: "",
    role: WORKSPACE_ROLE.ADMIN,
    pictureUrl: githubAvatar(29_683_763),
  },
  CHARLES: {
    userId: "user-charles",
    name: "Charles Pan",
    email: "",
    role: WORKSPACE_ROLE.OWNER,
    pictureUrl: githubAvatar(30_245_070),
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

const LIVED_IN_WORKSPACE: Workspace = {
  id: LIVED_IN_WORKSPACE_ID,
  name: "Stage",
  slug: LIVED_IN_SLUG,
  role: LIVED_IN_ME.role,
  github: { login: LIVED_IN_ORG, active: true },
  memberCount: LIVED_IN_MEMBERS.length,
  pictureUrl: LIVED_IN_LOGO,
  experiments: [],
};

const LIVED_IN_PERSONAL_WORKSPACE: Workspace = {
  id: "workspace-dean",
  name: LIVED_IN_ME.name,
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
  memberCount: 1,
  pictureUrl: LIVED_IN_ME.pictureUrl,
  personal: true,
  experiments: [],
};

export const LIVED_IN_WORKSPACES: readonly Workspace[] = [
  LIVED_IN_WORKSPACE,
  LIVED_IN_PERSONAL_WORKSPACE,
];
