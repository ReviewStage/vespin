/**
 * setup-model.ts -- a new account's setup as every client walks it: its steps for each audience, whether the window owes it, and where it stands for an account a team invited, whenever the invitation was taken.
 *
 * An account is invited when it is a member of a team's workspace it does
 * not own, since a workspace's one owner is the account that made it. An
 * invitee may sign up moments before the invitation is sent, and setup's
 * first press keeps its place as Just me, so a place kept as Just me with no
 * team of its own made is walked as the invited steps once a team is joined,
 * from the first of them it has not passed, so the team it joins greets it.
 * A place for a team, or one that made a team of its own, keeps its own
 * steps.
 */

import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { SETUP_AUDIENCE, type SetupAudience, type SetupPlace } from "./setup-place.js";

export const SETUP_STEP = {
  WELCOME: "welcome",
  SURVEY: "survey",
  /** The team an invited account joins, in Welcome's place. */
  JOINING: "joining",
  TEAM: "team",
  AGENT: "agent",
  GITHUB: "github",
  TOOLS: "tools",
} as const;

export type SetupStep = (typeof SETUP_STEP)[keyof typeof SETUP_STEP];

/** Where setup starts, before a first press keeps a place. */
const SETUP_START: SetupPlace = { audience: SETUP_AUDIENCE.ME, at: 0 };

/** Each step of Just me's that an invited account walks as another: Welcome as the team it joins. */
const INVITED_STEP_OF: Partial<Record<SetupStep, SetupStep>> = {
  [SETUP_STEP.WELCOME]: SETUP_STEP.JOINING,
};

/** What of a workspace says whether the account joined it by invitation. */
type JoinedReading = Pick<Workspace, "personal" | "role">;

// Note that the survey comes first for an account's own setup, because asked after Just me or With my team it stood between choosing a team and setting it up, but an invited account is greeted by the team it joins first.
// Note that a kept place names its step by index, so a step added before another moves a place kept at that one back a step, as the joining card moved an invited place an earlier build kept at Connect an agent back to the survey, its answers standing, once.
export function setupSteps(audience: SetupAudience): readonly SetupStep[] {
  switch (audience) {
    case SETUP_AUDIENCE.TEAM:
      return [
        SETUP_STEP.SURVEY,
        SETUP_STEP.WELCOME,
        SETUP_STEP.TEAM,
        SETUP_STEP.AGENT,
        SETUP_STEP.GITHUB,
        SETUP_STEP.TOOLS,
      ];
    case SETUP_AUDIENCE.INVITED:
      return [SETUP_STEP.JOINING, SETUP_STEP.SURVEY, SETUP_STEP.AGENT];
    case SETUP_AUDIENCE.ME:
      return [
        SETUP_STEP.SURVEY,
        SETUP_STEP.WELCOME,
        SETUP_STEP.AGENT,
        SETUP_STEP.GITHUB,
        SETUP_STEP.TOOLS,
      ];
  }
}

/** The step a place stands at, by its index among its audience's steps, held to them, since a place kept by another client or an earlier build may stand past the last. */
export function setupAtOf(place: SetupPlace): number {
  return Math.min(Math.max(place.at, 0), setupSteps(place.audience).length - 1);
}

/**
 * The team's workspace an account was invited into: the first of its
 * workspaces, in the order they are listed, that is a team's rather than its
 * own first one and that it does not own; none where it joined none.
 */
export function joinedTeamOf<Listed extends JoinedReading>(
  workspaces: readonly Listed[],
): Listed | undefined {
  return workspaces.find(
    (workspace) => workspace.personal !== true && workspace.role !== WORKSPACE_ROLE.OWNER,
  );
}

/** Whether a team invited the account, as setup's gate reads it: nothing before its workspaces are read, and none where that read failed. */
export function setupInvitedOf(
  workspaces: readonly JoinedReading[],
  readFailed: boolean,
): boolean | undefined {
  if (workspaces.length === 0) return readFailed ? false : undefined;

  return joinedTeamOf(workspaces) !== undefined;
}

/**
 * Where setup stands for an account: the place it kept, else where setup
 * starts, walked as the invited steps where it joined a team while its place
 * stood as Just me with no team of its own made, at the first of them it has
 * not passed, Welcome passed counting as the joining card, and at the last
 * where it passed them all, as at GitHub or the tools. Note that the steps
 * passed are carried by name rather than by index, so the invited steps may
 * stand in any order and the joining card is never skipped before it is
 * passed.
 */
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

export function setupGate(account: {
  readonly id: string | undefined;
  readonly fresh: boolean | undefined;
  readonly finished: boolean;
  readonly accountRead: boolean;
  readonly started: boolean;
  readonly invited: boolean | undefined;
  readonly agent: boolean | undefined;
}): SetupGate {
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
