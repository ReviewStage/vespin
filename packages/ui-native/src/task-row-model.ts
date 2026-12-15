import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { pullRequestMarkLabel, pullRequestMarkState } from "@repo/features/pull-request-model";
import { TASK_AGENTS_STATUS, type TaskAgentsStatus } from "@repo/features/task-agents-model";
import type { TaskPullRequestLine } from "@repo/features/task-wire";
import type { MarkLook } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";

export type TaskRowPullRequest = Pick<TaskPullRequestLine, "state" | "queued">;

const PULL_REQUEST_HEARD = "Pull request";

export interface PullRequestRowMark extends MarkLook {
  readonly heard: string;
}

export function pullRequestRowMark(pullRequest: TaskRowPullRequest): PullRequestRowMark {
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)];

  return {
    symbol: look.symbol,
    tone: look.tone,
    heard: `${PULL_REQUEST_HEARD} ${pullRequestMarkLabel(pullRequest)}`,
  };
}

export function taskRowHasAgentMarks(
  agents: TaskAgentsStatus | undefined,
  pullRequest: TaskRowPullRequest | undefined,
): boolean {
  return (
    pullRequest !== undefined || (agents !== undefined && agents.kind !== TASK_AGENTS_STATUS.NONE)
  );
}

function agentsStatusHeard(agents: TaskAgentsStatus | undefined): string | undefined {
  switch (agents?.kind) {
    case TASK_AGENTS_STATUS.FAILED:
      return GLYPH_STATE_WORDS[GLYPH_STATE.FAILED];
    case TASK_AGENTS_STATUS.WORKING:
      return GLYPH_STATE_WORDS[GLYPH_STATE.WORKING];
    case TASK_AGENTS_STATUS.PULL_REQUEST:
      return pullRequestRowMark(agents.pullRequest).heard;
    case TASK_AGENTS_STATUS.NONE:
    case undefined:
      return undefined;
    default: {
      const unhandled: never = agents;
      throw new Error(
        `A task's agents stand in no status a row says: ${JSON.stringify(unhandled)}`,
      );
    }
  }
}

export function taskRowAgentsHeard(
  agents: TaskAgentsStatus | undefined,
  pullRequest: TaskRowPullRequest | undefined,
): readonly (string | undefined)[] {
  const status = agentsStatusHeard(agents);

  if (pullRequest === undefined) return [status];

  const mark = pullRequestRowMark(pullRequest).heard;

  return agents?.kind === TASK_AGENTS_STATUS.PULL_REQUEST ? [mark] : [mark, status];
}
