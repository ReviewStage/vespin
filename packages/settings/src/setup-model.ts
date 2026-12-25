import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { SETUP_AUDIENCE, type SetupAudience, type SetupPlace } from "./setup-place.js";

export const SETUP_STEP = {
  WELCOME: "welcome",
  SURVEY: "survey",
  JOINING: "joining",
  TEAM: "team",
  AGENT: "agent",
  GITHUB: "github",
  MAC: "mac",
} as const;

export type SetupStep = (typeof SETUP_STEP)[keyof typeof SETUP_STEP];

export const SETUP_SURFACE = {
  MAC_BROWSER: "mac-browser",
  ELSEWHERE: "elsewhere",
} as const;

export type SetupSurface = (typeof SETUP_SURFACE)[keyof typeof SETUP_SURFACE];

const SURFACE_STEPS: Record<SetupSurface, readonly SetupStep[]> = {
  [SETUP_SURFACE.MAC_BROWSER]: [SETUP_STEP.MAC],
  [SETUP_SURFACE.ELSEWHERE]: [],
};

const SETUP_START: SetupPlace = { audience: SETUP_AUDIENCE.ME, at: 0 };

const INVITED_STEP_OF: Partial<Record<SetupStep, SetupStep>> = {
  [SETUP_STEP.WELCOME]: SETUP_STEP.JOINING,
};

type JoinedReading = Pick<Workspace, "personal" | "role">;

export function setupSteps(audience: SetupAudience): readonly SetupStep[] {
  switch (audience) {
    case SETUP_AUDIENCE.TEAM:
      return [
        SETUP_STEP.SURVEY,
        SETUP_STEP.WELCOME,
        SETUP_STEP.TEAM,
        SETUP_STEP.AGENT,
        SETUP_STEP.GITHUB,
      ];
    case SETUP_AUDIENCE.INVITED:
      return [SETUP_STEP.JOINING, SETUP_STEP.SURVEY, SETUP_STEP.AGENT];
    case SETUP_AUDIENCE.ME:
      return [SETUP_STEP.SURVEY, SETUP_STEP.WELCOME, SETUP_STEP.AGENT, SETUP_STEP.GITHUB];
  }
}

export function setupStepsOn(audience: SetupAudience, surface: SetupSurface): readonly SetupStep[] {
  return [...setupSteps(audience), ...SURFACE_STEPS[surface]];
}

export function setupAtOf(
  place: SetupPlace,
  surface: SetupSurface = SETUP_SURFACE.ELSEWHERE,
): number {
  return Math.min(Math.max(place.at, 0), setupStepsOn(place.audience, surface).length - 1);
}

export function joinedTeamOf<Listed extends JoinedReading>(
  workspaces: readonly Listed[],
): Listed | undefined {
  return workspaces.find(
    (workspace) => workspace.personal !== true && workspace.role !== WORKSPACE_ROLE.OWNER,
  );
}

export function setupInvitedOf(
  workspaces: readonly JoinedReading[],
  readFailed: boolean,
): boolean | undefined {
  if (workspaces.length === 0) return readFailed ? false : undefined;

  return joinedTeamOf(workspaces) !== undefined;
}

export function setupPlaceOf(
  kept: SetupPlace | undefined,
  workspaces: readonly JoinedReading[],
): SetupPlace {
  const place = kept ?? SETUP_START;
  const own = place.audience !== SETUP_AUDIENCE.ME || place.team !== undefined;

  if (own || joinedTeamOf(workspaces) === undefined) return place;
  const invited = setupSteps(SETUP_AUDIENCE.INVITED);

  const passed = setupSteps(place.audience)
    .slice(0, setupAtOf(place))
    .map((step) => INVITED_STEP_OF[step] ?? step);

  const next = invited.findIndex((step) => !passed.includes(step));

  return { audience: SETUP_AUDIENCE.INVITED, at: next < 0 ? invited.length - 1 : next };
}

export const SETUP_GATE = {
  NONE: "none",
  WAIT: "wait",
  OWED: "owed",
} as const;

export type SetupGate = (typeof SETUP_GATE)[keyof typeof SETUP_GATE];

type SetupReading = {
  readonly id: string | undefined;
  readonly fresh: boolean | undefined;
  readonly finished: boolean;
  readonly accountRead: boolean;
  readonly started: boolean;
  readonly invited: boolean | undefined;
  readonly agent: boolean | undefined;
};

export function setupGate(account: SetupReading): SetupGate {
  if (account.id === undefined || account.finished) return SETUP_GATE.NONE;

  if (account.started) return account.accountRead ? SETUP_GATE.OWED : SETUP_GATE.WAIT;

  if (account.agent === true) {
    return account.fresh !== false && !account.accountRead ? SETUP_GATE.WAIT : SETUP_GATE.NONE;
  }

  if (account.invited === true) {
    return account.accountRead && account.agent === false ? SETUP_GATE.OWED : SETUP_GATE.NONE;
  }

  if (account.fresh === false) return SETUP_GATE.NONE;

  const unread =
    account.fresh === undefined ||
    !account.accountRead ||
    account.invited === undefined ||
    account.agent === undefined;

  return unread ? SETUP_GATE.WAIT : SETUP_GATE.OWED;
}

export function setupMayCome(account: SetupReading): boolean {
  const gate = setupGate({
    ...account,
    accountRead: true,
    invited: account.invited ?? true,
    agent: account.agent ?? false,
  });

  return gate !== SETUP_GATE.NONE;
}
