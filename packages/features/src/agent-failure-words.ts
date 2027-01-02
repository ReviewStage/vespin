import {
  AGENT_FAILURE,
  AGENT_RUNTIME,
  type AgentFailure,
  type AgentRuntime,
  type NativeAgentRuntime,
} from "./agent-wire.js";
import {
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
  type DeviceLaunchStep,
  type DeviceLaunchUnstarted,
} from "./device-agent-wire.js";
import { HARNESS_SPEC, type HarnessSpec } from "./harness-spec.js";

export const LIMIT_REACHED_WORDS = "Usage limit reached";

const AGENT_FAILURE_WORDS = {
  [AGENT_FAILURE.MODEL]: "the model call failed",
  [AGENT_FAILURE.SANDBOX]: "the sandbox or checkout failed",
  [AGENT_FAILURE.GITHUB]: "GitHub refused or could not be reached",
  [AGENT_FAILURE.ABANDONED]: "it ran out of time",
  [AGENT_FAILURE.PROVIDER_KEY]:
    "your API key was refused or cannot be read; check its permissions and billing, or replace it in Settings",
  [AGENT_FAILURE.MACHINE_SIGN_IN]:
    "the machine isn't signed in to the agent's harness; sign in to Claude Code or Codex on that machine, or to Grok Build with vespin-host cursor-login there, then send a message",
  [AGENT_FAILURE.NOT_STARTED]: "the agent never started",
  [AGENT_FAILURE.FAST_ON_OWN_KEY]:
    "Fast isn't available on your own API key; choose the model with Fast off",
  [AGENT_FAILURE.FAST_NOT_ENABLED]:
    "Fast mode isn't enabled for this Anthropic organization; choose the model with Fast off",
  [AGENT_FAILURE.CONTEXT_OVERFLOW]: "the conversation was too long for the model",
  [AGENT_FAILURE.SESSION_ENDED]: "the agent's session ended and cannot be reached again",
  [AGENT_FAILURE.RUNNER_LOST]: "the agent's run was cut off before the turn ended",
  [AGENT_FAILURE.NO_PROGRESS]: "the agent stopped responding",
  [AGENT_FAILURE.LINE_UNTAKEN]: "no machine picked the turn up in time",
  [AGENT_FAILURE.PLAN_LIMIT]: "the plan hit its usage limit and the turn could not go on",
  [AGENT_FAILURE.REFUSAL]: "the model provider's safeguards flagged this conversation",
  [AGENT_FAILURE.CONNECTION_LOST]:
    "the connection to the model's provider was lost and did not come back",
  [AGENT_FAILURE.PLAN_MISSING]:
    "no plan is connected to pay for this agent; its starter connects one in Settings",
  [AGENT_FAILURE.PLAN_SIGNED_OUT]:
    "the plan paying for this agent is signed out; its starter connects it again in Settings",
  [AGENT_FAILURE.PLAN_UNREADABLE]:
    "the plan paying for this agent can't be read; its starter connects it again in Settings",
  [AGENT_FAILURE.PLAN_UNREACHABLE]: "the plan's provider didn't answer; try again in a moment",
  [AGENT_FAILURE.PLAN_INELIGIBLE]: "the plan paying for this agent isn't eligible to run it",
  [AGENT_FAILURE.MODEL_NOT_IN_PLAN]:
    "the plan or key this agent runs on doesn't include its model; choose another model",
  [AGENT_FAILURE.CREDENTIAL_MISSING]:
    "no API key or plan is connected for this agent's model provider; connect one in Settings",
  [AGENT_FAILURE.MACHINE_REMOVED]:
    "this agent's machine was removed; start a new agent in the cloud or add the machine again",
  [AGENT_FAILURE.MACHINE_AWAY]: "this agent's machine is offline; try again once it's back",
  [AGENT_FAILURE.NOT_REACHED_HERE]: "this agent can't be reached from here yet",
  [AGENT_FAILURE.MODES_UNSUPPORTED]:
    "this agent's machine runs an older version that can't ask for approval; update it, or switch this agent to Full access",
  [AGENT_FAILURE.MODE_REFUSED]: "this agent's machine refused its permission mode",
  [AGENT_FAILURE.HARNESS_MISSING]: "update the CLI on that machine, or switch models",
  [AGENT_FAILURE.DISK_FULL]: "the agent's machine ran out of disk space",
  [AGENT_FAILURE.OTHER]: undefined,
} as const satisfies Record<AgentFailure, string | undefined>;

const RESTART_ADVICE = "start a new one";

const MENDED_BY_NEW_AGENT: ReadonlySet<AgentFailure> = new Set([
  AGENT_FAILURE.NOT_STARTED,
  AGENT_FAILURE.SESSION_ENDED,
  AGENT_FAILURE.CONTEXT_OVERFLOW,
  AGENT_FAILURE.DISK_FULL,
]);

export function hostLostWords(host: string): string {
  return `${host} went offline. Unpushed changes stay on it.`;
}

const UNNAMED_HOST = "the agent's machine";

export function hostAsleepWords(host: string | undefined): string {
  return `Failed: ${host ?? UNNAMED_HOST} is asleep or offline`;
}

export function notOnHostYetWords(host: string | undefined): string {
  return `Not available on ${host ?? UNNAMED_HOST} yet`;
}

const LAUNCH_STOPPED_WORDS = {
  [DEVICE_LAUNCH_STEP.PREPARING]: "preparing the agent's folder",
  [DEVICE_LAUNCH_STEP.FETCHING]: "fetching the repository",
  [DEVICE_LAUNCH_STEP.STARTING]: "starting the agent",
} as const satisfies Record<DeviceLaunchStep, string>;

const LAUNCH_UNSTARTED_WORDS = {
  [DEVICE_LAUNCH_UNSTARTED.GITHUB_SIGN_IN]:
    "The machine couldn't start this agent: its GitHub sign-in can't reach the repository. Sign in with gh auth login, or set up SSH for the repository, then send a message to try again.",
} as const satisfies Record<DeviceLaunchUnstarted, string>;

export function launchStoppedWords(
  step: DeviceLaunchStep,
  runtime: NativeAgentRuntime | undefined,
  unstarted?: DeviceLaunchUnstarted,
): string {
  if (unstarted !== undefined) return LAUNCH_UNSTARTED_WORDS[unstarted];

  const doing =
    step === DEVICE_LAUNCH_STEP.STARTING && runtime !== undefined
      ? `starting ${HARNESS_SPEC[runtime].name}`
      : LAUNCH_STOPPED_WORDS[step];

  return `The machine couldn't start this agent: it failed while ${doing}. Send a message to try again.`;
}

export function mendedByNewAgent(failure: AgentFailure | undefined): boolean {
  return failure !== undefined && MENDED_BY_NEW_AGENT.has(failure);
}

function claudePlanRefusedByOrgWords(holder: string | undefined): string {
  return holder === undefined
    ? "your organization turned off Claude subscription access for Claude Code; ask an Anthropic admin to turn it back on, or add an API key in Settings"
    : `${holder}'s organization turned off Claude subscription access for Claude Code; an Anthropic admin can turn it back on, or ${holder} can add an API key in Settings`;
}

function keyRefusedWords(holder: string | undefined, rule: string): string {
  return holder === undefined
    ? `your API key was refused or cannot be read; ${rule}, so replace yours in Settings with one from its dashboard`
    : `${holder}'s API key was refused or cannot be read; ${rule}, so ${holder} can replace it in Settings with one from its dashboard`;
}

export function agentFailureWords(
  failure: AgentFailure,
  holder: string | undefined,
  continuable = false,
  runtime?: AgentRuntime,
): string | undefined {
  const spec: HarnessSpec | undefined =
    runtime === undefined || runtime === AGENT_RUNTIME.RETIRED ? undefined : HARNESS_SPEC[runtime];

  if (failure === AGENT_FAILURE.PLAN_INELIGIBLE && spec?.planNeedsOrganization === true) {
    return claudePlanRefusedByOrgWords(holder);
  }

  if (failure === AGENT_FAILURE.MODEL_NOT_IN_PLAN && spec?.modelNotInPlan !== undefined) {
    return spec.modelNotInPlan;
  }

  if (failure === AGENT_FAILURE.PROVIDER_KEY && spec?.keyRule !== undefined) {
    return keyRefusedWords(holder, spec.keyRule);
  }

  if (holder !== undefined && failure === AGENT_FAILURE.PROVIDER_KEY) {
    return `${holder}'s API key was refused or cannot be read; ${holder} can check its permissions and billing, or replace it in Settings`;
  }

  if (holder !== undefined && failure === AGENT_FAILURE.FAST_ON_OWN_KEY) {
    return `Fast isn't available on ${holder}'s own API key; choose the model with Fast off`;
  }

  const words = AGENT_FAILURE_WORDS[failure];
  const advises = !continuable && mendedByNewAgent(failure);

  return words === undefined || !advises ? words : `${words}; ${RESTART_ADVICE}`;
}
