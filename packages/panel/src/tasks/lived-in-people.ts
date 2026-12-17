import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";

export const LIVED_IN_WORKSPACE_ID = "workspace-stage";

export const LIVED_IN_SLUG = "stage";

const LIVED_IN_ORG = "ReviewStage";

export const LIVED_IN_REPOSITORY = {
  VESPIN: `${LIVED_IN_ORG}/vespin`,
} as const;

const LIVED_IN_LOGO =
  "data:image/webp;base64," +
  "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";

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
