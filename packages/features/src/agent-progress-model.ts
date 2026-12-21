import { agentAtWork } from "./agent-status.js";
import {
  AGENT_MILESTONE,
  AGENT_STATUS,
  type AgentMilestone,
  type AgentPullRequest,
  type AgentSummary,
  type ListedAgent,
  REVIEW_STATE,
  type ReviewState,
} from "./agent-wire.js";
import { GLYPH_STATE, GLYPH_STATE_WORDS, STOPPED_WORDS } from "./glyph-state.js";
import { countWords, TERM } from "./words.js";

export const PROGRESS_STATE = {
  DONE: "done",
  WORKING: "working",
  FAILED: "failed",
  STOPPED: "stopped",
} as const;

export type ProgressState = (typeof PROGRESS_STATE)[keyof typeof PROGRESS_STATE];

export const PROGRESS_STATE_WORDS = {
  [PROGRESS_STATE.DONE]: "Done",
  [PROGRESS_STATE.WORKING]: GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
  [PROGRESS_STATE.FAILED]: GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
  [PROGRESS_STATE.STOPPED]: STOPPED_WORDS,
} as const satisfies Record<ProgressState, string>;

interface ProgressLine {
  readonly state: ProgressState;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly at?: number | undefined;
}

export interface ProgressRetry extends ProgressLine {
  readonly count: number;
}

export interface ProgressStep extends ProgressLine {
  readonly retry?: ProgressRetry | undefined;
}

export interface AgentProgress {
  readonly steps: readonly ProgressStep[];
  readonly done: number;
}

type ProgressAgent = Pick<AgentSummary, "status" | "createdAt" | "runStartedAt"> &
  Partial<Pick<ListedAgent, "settledAt" | "milestones">>;

type OpenedPullRequest = Pick<
  AgentPullRequest,
  "number" | "additions" | "deletions" | "changedFiles"
>;

const CHECKS_WORDS = {
  FAILED: "Checks failed",
  RERUN: "Checks rerun",
  RUNNING: "Checks running",
  PASSED: "Checks passed",
} as const;

const CONTINUED_WORDS = "Continued";

const FINISHED_WORDS = "Finished";

const REVIEW_WORDS = {
  [REVIEW_STATE.APPROVED]: "Approved",
  [REVIEW_STATE.CHANGES_REQUESTED]: "Changes requested",
  [REVIEW_STATE.DISMISSED]: "Review dismissed",
  [REVIEW_STATE.COMMENTED]: "Reviewed",
  [REVIEW_STATE.REQUESTED]: "Review requested",
} as const satisfies Record<ReviewState, string>;

export function progressStanding(step: ProgressStep): ProgressState {
  return step.retry?.state ?? step.state;
}

function doneStep(title: string, at: number, detail?: string): ProgressStep {
  return { state: PROGRESS_STATE.DONE, title, at, detail };
}

function failedChecksTitle({ failedChecks = [] }: AgentMilestone): string {
  return failedChecks.length === 0
    ? CHECKS_WORDS.FAILED
    : `${CHECKS_WORDS.FAILED}: ${failedChecks.join(", ")}`;
}

function reviewTitle({ by, review }: AgentMilestone): string {
  const words = REVIEW_WORDS[review ?? REVIEW_STATE.COMMENTED];

  return by === undefined ? words : `${words} by ${by}`;
}

function openedStep(
  { at, number }: AgentMilestone,
  pullRequest: OpenedPullRequest | undefined,
): ProgressStep {
  const title = number === undefined ? "Opened a pull request" : `Opened #${number}`;

  if (pullRequest === undefined || pullRequest.number !== number) return doneStep(title, at);
  const { additions, deletions, changedFiles } = pullRequest;

  return doneStep(
    title,
    at,
    `+${additions} −${deletions} · ${countWords(changedFiles, TERM.FILE)}`,
  );
}

function milestoneSteps(
  milestones: readonly AgentMilestone[],
  pullRequest: OpenedPullRequest | undefined,
): readonly ProgressStep[] {
  const steps: ProgressStep[] = [];
  const failedChecks = new Map<number | undefined, number>();
  let failedTurn: number | undefined;

  const retried = (index: number, line: ProgressLine, again: 0 | 1) => {
    const step = steps[index];

    if (step === undefined) return;
    steps[index] = { ...step, retry: { ...line, count: (step.retry?.count ?? 0) + again } };
  };

  for (const milestone of milestones) {
    const { kind, at, number } = milestone;
    const failing = failedChecks.get(number);

    const turnStep = kind === AGENT_MILESTONE.FAILED || kind === AGENT_MILESTONE.CONTINUED;

    const continued =
      failedTurn !== undefined && steps[failedTurn]?.retry?.state === PROGRESS_STATE.DONE;

    if (!turnStep && continued) {
      failedTurn = undefined;
    }

    switch (kind) {
      case AGENT_MILESTONE.STARTED:
        steps.push(doneStep("Started", at));
        break;
      case AGENT_MILESTONE.FAILED:
        if (failedTurn === undefined) {
          failedTurn = steps.push({ state: PROGRESS_STATE.FAILED, title: "Failed", at }) - 1;
        } else {
          retried(failedTurn, { state: PROGRESS_STATE.FAILED, title: "Failed again", at }, 0);
        }

        break;
      case AGENT_MILESTONE.CONTINUED:
        if (failedTurn === undefined) steps.push(doneStep(CONTINUED_WORDS, at));
        else retried(failedTurn, { state: PROGRESS_STATE.DONE, title: CONTINUED_WORDS, at }, 1);
        break;
      case AGENT_MILESTONE.PULL_REQUEST_OPENED:
        steps.push(openedStep(milestone, pullRequest));
        break;
      case AGENT_MILESTONE.CHECKS_FAILED: {
        const line = { state: PROGRESS_STATE.FAILED, title: failedChecksTitle(milestone), at };

        if (failing === undefined) failedChecks.set(number, steps.push(line) - 1);
        else retried(failing, line, 0);
        break;
      }

      case AGENT_MILESTONE.CHECKS_RERUN:
        if (failing === undefined) steps.push(doneStep(CHECKS_WORDS.RERUN, at));
        else
          retried(failing, { state: PROGRESS_STATE.WORKING, title: CHECKS_WORDS.RUNNING, at }, 1);
        break;
      case AGENT_MILESTONE.CHECKS_PASSED:
        if (failing === undefined) steps.push(doneStep(CHECKS_WORDS.PASSED, at));
        else retried(failing, doneStep(CHECKS_WORDS.PASSED, at), 0);
        failedChecks.delete(number);
        break;
      case AGENT_MILESTONE.REVIEWED:
        steps.push(doneStep(reviewTitle(milestone), at));
        break;
      case AGENT_MILESTONE.QUEUED:
        steps.push(doneStep("Joined the merge queue", at));
        break;
      case AGENT_MILESTONE.DEQUEUED:
        steps.push(doneStep("Left the merge queue", at));
        break;
      case AGENT_MILESTONE.MERGED:
      case AGENT_MILESTONE.CLOSED: {
        const retry = failing === undefined ? undefined : steps[failing]?.retry;

        if (failing !== undefined && retry?.state === PROGRESS_STATE.WORKING) {
          retried(failing, { ...retry, ...doneStep(CHECKS_WORDS.RERUN, retry.at ?? at) }, 0);
        }

        failedChecks.delete(number);
        steps.push(doneStep(kind === AGENT_MILESTONE.MERGED ? "Merged" : "Closed", at));
        break;
      }
    }
  }

  return steps;
}

function statusStep({ status, runStartedAt, settledAt }: ProgressAgent): ProgressStep | undefined {
  if (agentAtWork(status)) {
    return {
      state: PROGRESS_STATE.WORKING,
      title: PROGRESS_STATE_WORDS[PROGRESS_STATE.WORKING],
      at: runStartedAt,
    };
  }

  if (status === AGENT_STATUS.FAILED) {
    return {
      state: PROGRESS_STATE.FAILED,
      title: PROGRESS_STATE_WORDS[PROGRESS_STATE.FAILED],
      at: settledAt,
    };
  }

  if (status === AGENT_STATUS.CANCELED) {
    return { state: PROGRESS_STATE.STOPPED, title: STOPPED_WORDS, at: settledAt };
  }

  return settledAt === undefined ? undefined : doneStep(FINISHED_WORDS, settledAt);
}

function withStatus(steps: readonly ProgressStep[], agent: ProgressAgent): readonly ProgressStep[] {
  const step = statusStep(agent);
  const failed = agent.milestones?.some(({ kind }) => kind === AGENT_MILESTONE.FAILED) === true;

  if (step === undefined || (step.state === PROGRESS_STATE.FAILED && failed)) return steps;

  if (
    step.state === PROGRESS_STATE.WORKING &&
    steps.some((each) => progressStanding(each) === PROGRESS_STATE.WORKING)
  ) {
    return steps;
  }

  const { at } = step;

  const after =
    step.state === PROGRESS_STATE.WORKING || at === undefined
      ? -1
      : steps.findIndex((each) => each.at !== undefined && each.at > at);

  return after === -1 ? [...steps, step] : steps.toSpliced(after, 0, step);
}

export function agentProgress(
  agent: ProgressAgent,
  pullRequest?: OpenedPullRequest | undefined,
): AgentProgress {
  const milestones = agent.milestones ?? [{ kind: AGENT_MILESTONE.STARTED, at: agent.createdAt }];
  const steps = withStatus(milestoneSteps(milestones, pullRequest), agent);

  return {
    steps,
    done: steps.filter((step) => progressStanding(step) === PROGRESS_STATE.DONE).length,
  };
}
