import { SETUP_AUDIENCE, type SetupAudience } from "./setup-place.js";

export const SETUP_STEP = {
  WELCOME: "welcome",
  SURVEY: "survey",
  TEAM: "team",
  AGENT: "agent",
  GITHUB: "github",
  TOOLS: "tools",
} as const;

export type SetupStep = (typeof SETUP_STEP)[keyof typeof SETUP_STEP];

export const GITHUB_PURPOSE = "Agents work in your repositories and open pull requests.";

/** What setup's Connect an agent says under its title, the plans named as the connect banner names them. */
export const AGENT_PURPOSE = "Connect your Claude or Codex plan, or an API key.";

// Note that the survey comes first for every audience, because asked after Just me or With my team it stood between choosing a team and setting it up.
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
      return [SETUP_STEP.SURVEY, SETUP_STEP.AGENT];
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
