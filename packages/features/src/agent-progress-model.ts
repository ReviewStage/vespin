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
import { pullRequestOpen } from "./manager-overview-model.js";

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

export interface ProgressStep {
  readonly state: ProgressState;
  readonly title: string;
  readonly at: number;
  readonly retries: number;
}

export interface AgentProgress {
  readonly state: ProgressState;
  readonly steps: readonly ProgressStep[];
}

type ProgressAgent = Pick<AgentSummary, "status"> & Partial<Pick<ListedAgent, "milestones">>;

type StandingPullRequest = Pick<AgentPullRequest, "number" | "state">;

const REVIEW_WORDS = {
  [REVIEW_STATE.APPROVED]: "Approved",
  [REVIEW_STATE.CHANGES_REQUESTED]: "Changes requested",
  [REVIEW_STATE.DISMISSED]: "Review dismissed",
  [REVIEW_STATE.COMMENTED]: "Reviewed",
  [REVIEW_STATE.REQUESTED]: "Review requested",
} as const satisfies Record<ReviewState, string>;

function checksFailedTitle({ failedChecks = [] }: AgentMilestone): string {
  return failedChecks.length === 0 ? "Checks failed" : `Checks failed: ${failedChecks.join(", ")}`;
}

function reviewTitle({ by, review }: AgentMilestone): string {
  const words = REVIEW_WORDS[review ?? REVIEW_STATE.COMMENTED];

  return by === undefined ? words : `${words} by ${by}`;
}

function numbered(words: string, { number }: AgentMilestone): string {
  return number === undefined ? words : `${words} #${number}`;
}

interface Told {
  readonly steps: readonly ProgressStep[];
  readonly unsettled: ProgressState | undefined;
}

function told(
  milestones: readonly AgentMilestone[],
  pullRequest: StandingPullRequest | undefined,
): Told {
  let steps: readonly ProgressStep[] = [];
  let turn: ProgressStep | undefined;
  const checks = new Map<number | undefined, ProgressStep>();
  const settled = new Set<number | undefined>();

  const moved = (
    was: ProgressStep | undefined,
    now: Omit<ProgressStep, "retries">,
    again: 0 | 1 = 0,
  ): ProgressStep => {
    const step = { ...now, retries: (was?.retries ?? 0) + again };
    steps = [...steps.filter((each) => each !== was), step];

    return step;
  };

  for (const milestone of milestones) {
    const { kind, at, number } = milestone;
    const checked = checks.get(number);

    switch (kind) {
      case AGENT_MILESTONE.FAILED:
        turn = moved(turn, { state: PROGRESS_STATE.FAILED, title: "Failed", at });
        break;
      case AGENT_MILESTONE.CONTINUED:
        turn = moved(turn, { state: PROGRESS_STATE.DONE, title: "Continued", at }, 1);
        break;
      case AGENT_MILESTONE.PULL_REQUEST_OPENED:
        moved(undefined, { state: PROGRESS_STATE.DONE, title: numbered("Opened", milestone), at });
        break;
      case AGENT_MILESTONE.CHECKS_FAILED:
        checks.set(
          number,
          moved(checked, { state: PROGRESS_STATE.FAILED, title: checksFailedTitle(milestone), at }),
        );

        break;
      case AGENT_MILESTONE.CHECKS_RERUN:
        checks.set(
          number,
          moved(checked, { state: PROGRESS_STATE.WORKING, title: "Checks running", at }, 1),
        );

        break;
      case AGENT_MILESTONE.CHECKS_PASSED:
        if (checked !== undefined) {
          checks.set(
            number,
            moved(checked, { state: PROGRESS_STATE.DONE, title: "Checks passed", at }),
          );
        }

        break;
      case AGENT_MILESTONE.REVIEWED: {
        const title = reviewTitle(milestone);
        const last = steps.at(-1);

        moved(last?.title === title ? last : undefined, { state: PROGRESS_STATE.DONE, title, at });
        break;
      }

      case AGENT_MILESTONE.MERGED:
      case AGENT_MILESTONE.CLOSED:
        if (checked?.state === PROGRESS_STATE.WORKING) {
          checks.set(
            number,
            moved(checked, { ...checked, state: PROGRESS_STATE.DONE, title: "Checks rerun" }),
          );
        }

        settled.add(number);
        moved(undefined, {
          state: PROGRESS_STATE.DONE,
          title: numbered(kind === AGENT_MILESTONE.MERGED ? "Merged" : "Closed", milestone),
          at,
        });

        break;
      case AGENT_MILESTONE.STARTED:
      case AGENT_MILESTONE.QUEUED:
      case AGENT_MILESTONE.DEQUEUED:
        break;
    }
  }

  if (pullRequest !== undefined && pullRequestOpen(pullRequest.state)) {
    settled.delete(pullRequest.number);
  }

  const open = [...checks].flatMap(([number, step]) => (settled.has(number) ? [] : [step.state]));

  return {
    steps,
    unsettled: [PROGRESS_STATE.FAILED, PROGRESS_STATE.WORKING].find((state) =>
      open.includes(state),
    ),
  };
}

export function agentProgress(
  { status, milestones = [] }: ProgressAgent,
  pullRequest?: StandingPullRequest | undefined,
): AgentProgress {
  const { steps, unsettled } = told(milestones, pullRequest);

  if (agentAtWork(status)) return { state: PROGRESS_STATE.WORKING, steps };

  if (status === AGENT_STATUS.FAILED) return { state: PROGRESS_STATE.FAILED, steps };

  if (status === AGENT_STATUS.CANCELED) return { state: PROGRESS_STATE.STOPPED, steps };

  return { state: unsettled ?? PROGRESS_STATE.DONE, steps };
}
