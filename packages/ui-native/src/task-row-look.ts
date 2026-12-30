import type { UsageHold } from "@repo/features/agent-status";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TaskAgentsStatus } from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard } from "@repo/features/time-format";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import type { RowLineage } from "./agent-tree-model.js";
import { KIND_BADGE_HEARD, type KindBadgeKind } from "./kind-badge.js";
import { type Face, subTasksHeard } from "./marks.js";
import type { FoldWords, RowActs, RowFold, RowHeard } from "./row-look.js";
import type { RowSubmenu } from "./row-menu-model.js";
import { type TaskRowPullRequest, taskRowAgentsHeard } from "./task-row-model.js";
import { UNREAD_WORDS } from "./thread-row-look.js";

const AGENTS_SHOWN = "Agents shown";
const AGENTS_HIDDEN = "Agents hidden";
const SUB_TASKS_SHOWN = "Sub-tasks shown";
const SUB_TASKS_HIDDEN = "Sub-tasks hidden";

const NO_ASSIGNEE_HEARD = "No assignee";

const BLOCKED_WORDS = "Blocked";

type TaskRowLead =
  | {
      readonly status: TaskStatus;
      readonly statusMenu?: RowSubmenu | undefined;
      readonly agent?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly statusMenu?: undefined;
      readonly agent: {
        readonly kind: KindBadgeKind;
        readonly badged?: boolean | undefined;
        readonly face?: ManagerFace | undefined;
        readonly harness?: ModelProvider | undefined;
        readonly working: boolean;
        readonly lock?: string | undefined;
      };
    };

export type TaskRowProps = RowActs &
  TaskRowLead & {
    readonly id: string;
    readonly name: string;
    readonly unread?: boolean | undefined;
    readonly finished?: boolean | undefined;
    readonly agents?: TaskAgentsStatus | undefined;
    readonly pullRequest?: TaskRowPullRequest | undefined;
    readonly blocked?: boolean | undefined;
    readonly subTasks?: { readonly finished: number; readonly total: number } | undefined;
    readonly assignee?: Face | undefined;
    readonly unassigned?: boolean | undefined;
    readonly at?: number | undefined;
    readonly usageHold?: UsageHold | undefined;
    readonly taskKey?: string | undefined;
    readonly fold?: RowFold | undefined;
    readonly agentsFold?: RowFold | undefined;
    readonly depth?: number | undefined;
    readonly lineage?: RowLineage | undefined;
  };

export const SPARED_PIECE = {
  PRIVATE: "private",
  BADGE: "badge",
  BLOCKED: "blocked",
  SUB_TASKS: "sub-tasks",
  PULL_REQUEST: "pull-request",
  AGENTS: "agents",
} as const;

export type SparedPieceKind = (typeof SPARED_PIECE)[keyof typeof SPARED_PIECE];

export const SPARED_DROPS: Readonly<Record<SparedPieceKind, number | undefined>> = {
  [SPARED_PIECE.PRIVATE]: undefined,
  [SPARED_PIECE.BADGE]: 1,
  [SPARED_PIECE.BLOCKED]: undefined,
  [SPARED_PIECE.SUB_TASKS]: undefined,
  [SPARED_PIECE.PULL_REQUEST]: 2,
  [SPARED_PIECE.AGENTS]: 3,
};

export const SUB_TASK_FOLD: FoldWords = { show: "Show sub-tasks", hide: "Hide sub-tasks" };

export const SUB_TASKS_OF = "Sub-tasks of";

export const AGENTS_FOLD: FoldWords = { show: "Show agents", hide: "Hide agents" };

export const AGENTS_OF = "Agents of";

export function taskHeard(props: TaskRowProps, moment: number): RowHeard {
  const {
    name,
    status,
    agent,
    agentsFold,
    unread = false,
    blocked = false,
    agents,
    pullRequest,
    taskKey,
    fold,
    subTasks,
    assignee,
    unassigned = false,
    at,
    usageHold,
  } = props;

  return {
    label: name,
    value: [
      agent === undefined ? undefined : KIND_BADGE_HEARD[agent.kind],
      agent?.lock,
      unread && UNREAD_WORDS,
      status === undefined ? undefined : TASK_STATUS_WORDS[status],
      agent?.working === true && GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
      usageHold !== undefined && usageHoldWords(undefined, usageHold, moment),
      blocked && BLOCKED_WORDS,
      subTasks === undefined ? undefined : subTasksHeard(subTasks.finished, subTasks.total),
      ...taskRowAgentsHeard(agents, pullRequest),
      assignee?.name,
      unassigned && NO_ASSIGNEE_HEARD,
      at === undefined ? undefined : sinceHeard(at, moment),
      taskKey,
      fold !== undefined && (fold.open ? SUB_TASKS_SHOWN : SUB_TASKS_HIDDEN),
      agentsFold !== undefined && (agentsFold.open ? AGENTS_SHOWN : AGENTS_HIDDEN),
    ],
  };
}
