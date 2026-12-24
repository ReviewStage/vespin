import {
  AGENT_MILESTONE,
  type AgentMilestone,
  CHECK_STATE,
  type CheckState,
  PULL_REQUEST_STATE,
  type PullRequestState,
  REVIEW_STATE,
  type ReviewState,
} from "@repo/features/agent-wire";
import { REVIEW_WORDS } from "@repo/features/pull-request-model";

export const PROGRESS_MARK = {
  FAILED: "failed",
  CHECKS: "checks",
  PULL_REQUEST: "pull-request",
  REVIEW: "review",
} as const;

export type ProgressMark =
  | { readonly kind: typeof PROGRESS_MARK.FAILED }
  | { readonly kind: typeof PROGRESS_MARK.CHECKS; readonly state: CheckState }
  | {
      readonly kind: typeof PROGRESS_MARK.PULL_REQUEST;
      readonly state: PullRequestState;
      readonly number: number;
    }
  | { readonly kind: typeof PROGRESS_MARK.REVIEW; readonly state: ReviewState };

export interface ProgressStep {
  readonly id: number;
  readonly mark?: ProgressMark | undefined;
  readonly title: string;
  readonly at: number;
  readonly retries: number;
}

function checksFailedTitle({ failedChecks = [] }: AgentMilestone): string {
  return failedChecks.length === 0 ? "Checks failed" : `Checks failed: ${failedChecks.join(", ")}`;
}

const PULL_REQUEST_STEPS = {
  [AGENT_MILESTONE.PULL_REQUEST_OPENED]: { words: "Opened", state: PULL_REQUEST_STATE.OPEN },
  [AGENT_MILESTONE.MERGED]: { words: "Merged", state: PULL_REQUEST_STATE.MERGED },
  [AGENT_MILESTONE.CLOSED]: { words: "Closed", state: PULL_REQUEST_STATE.CLOSED },
} as const;

type StepLook = Pick<ProgressStep, "mark" | "title">;

function checksLook(state: CheckState, title: string): StepLook {
  return { mark: { kind: PROGRESS_MARK.CHECKS, state }, title };
}

function pullRequestLook(
  kind: keyof typeof PULL_REQUEST_STEPS,
  number: number | undefined,
): StepLook {
  const { words, state } = PULL_REQUEST_STEPS[kind];

  return number === undefined
    ? { title: words }
    : { mark: { kind: PROGRESS_MARK.PULL_REQUEST, state, number }, title: `${words} #${number}` };
}

function reviewLook({ by, review: state = REVIEW_STATE.COMMENTED }: AgentMilestone): StepLook {
  const words = REVIEW_WORDS[state];

  return {
    mark: { kind: PROGRESS_MARK.REVIEW, state },
    title: by === undefined ? words : `${words} by ${by}`,
  };
}

export function agentProgress(
  milestones: readonly AgentMilestone[] | undefined = [],
): readonly ProgressStep[] {
  let steps: readonly ProgressStep[] = [];
  let begun = 0;
  let turn: ProgressStep | undefined;
  let reviewed: number | undefined;
  const checks = new Map<number | undefined, ProgressStep>();

  const moved = (
    was: ProgressStep | undefined,
    look: StepLook,
    at: number,
    again: 0 | 1 = 0,
  ): ProgressStep => {
    const step = { id: was?.id ?? begun++, ...look, at, retries: (was?.retries ?? 0) + again };
    steps = [...steps.filter((each) => each !== was), step];

    return step;
  };

  for (const milestone of milestones) {
    const { kind, at, number } = milestone;
    const checked = checks.get(number);

    switch (kind) {
      case AGENT_MILESTONE.FAILED:
        turn = moved(turn, { mark: { kind: PROGRESS_MARK.FAILED }, title: "Failed" }, at);
        break;
      case AGENT_MILESTONE.CONTINUED:
        turn = moved(turn, { title: "Continued" }, at, 1);
        break;
      case AGENT_MILESTONE.CHECKS_FAILED:
        checks.set(
          number,
          moved(checked, checksLook(CHECK_STATE.FAILED, checksFailedTitle(milestone)), at),
        );

        break;
      case AGENT_MILESTONE.CHECKS_RERUN:
        checks.set(
          number,
          moved(checked, checksLook(CHECK_STATE.PENDING, "Checks running"), at, 1),
        );

        break;
      case AGENT_MILESTONE.CHECKS_PASSED:
        if (checked !== undefined) {
          checks.set(number, moved(checked, checksLook(CHECK_STATE.PASSED, "Checks passed"), at));
        }

        break;
      case AGENT_MILESTONE.REVIEWED: {
        const look = reviewLook(milestone);
        const last = steps.at(-1);
        const again = reviewed === number && last?.title === look.title;
        moved(again ? last : undefined, look, at);
        reviewed = number;
        break;
      }

      case AGENT_MILESTONE.MERGED:
      case AGENT_MILESTONE.CLOSED: {
        const { mark } = checked ?? {};

        if (
          checked !== undefined &&
          mark?.kind === PROGRESS_MARK.CHECKS &&
          mark.state === CHECK_STATE.PENDING
        ) {
          const { id, at: ranAt, retries } = checked;
          const rerun = { id, title: "Checks rerun", at: ranAt, retries };
          steps = steps.map((each) => (each === checked ? rerun : each));
          checks.set(number, rerun);
        }

        moved(undefined, pullRequestLook(kind, number), at);
        break;
      }

      case AGENT_MILESTONE.PULL_REQUEST_OPENED:
        moved(undefined, pullRequestLook(kind, number), at);
        break;
      case AGENT_MILESTONE.STARTED:
      case AGENT_MILESTONE.QUEUED:
      case AGENT_MILESTONE.DEQUEUED:
        break;
    }
  }

  return steps;
}
