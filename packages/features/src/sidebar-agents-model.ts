/**
 * sidebar-agents-model.ts -- the sidebar's agents grouped under their Manager: which of the reader's own agents stand while they are open, each under the Manager it works under, and the rest under Other agents.
 *
 * The sidebar lists agents, not tasks. An agent works under the Manager
 * `managerOfAgent` names, its task's, else the one that started it, and
 * stands nested under that Manager's row wherever the row is drawn. One whose
 * Manager is none, or one the reader cannot see (another member's Chief of
 * Staff, an archived Manager), stands under Other agents at the end.
 *
 * A member's sidebar lists only their own agents (`agentIsReaders`): one
 * whose task is assigned to them, or, where its task has no assignee or it
 * has no task, one they started. Note that an agent a Manager starts is
 * started as the member who asked for it, so it is that member's, never the
 * Manager owner's. Everyone else's agents stand in no group, under a shared
 * Manager, a Chief of Staff, or Other agents alike, and are reached from
 * their task, search, and the Inbox; a reader not known, as for a fixture,
 * reads every agent as theirs.
 *
 * An agent stands only while it is open (`agentStandsOpen`): at work, waiting
 * on someone, unread, with a pull request open or a draft, or shown. One that
 * finished and holds nothing more of the reader's drops off, as a finished
 * automation run's task drops off the old task list (`finished-runs.ts`);
 * an archived one never stands. An agent the reader pinned or put in one of
 * their sections stands there alone, whatever its state, so it is kept
 * apart from the groups (`apart`). A Manager itself is no agent of a
 * group: its row heads one.
 *
 * DOM-free, so the iOS app's sidebar groups its agents by the same rule.
 */

import { AGENT_STATUS, type AgentSummary } from "./agent-wire.js";
import { type ManagedAgent, managerOfAgent } from "./manager-of-agent.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import type { TaskSummary } from "./task-wire.js";
import { isManager } from "./workspace-managers-model.js";

/** What of an agent the grouping reads. */
export type GroupedAgent = ManagedAgent &
  Pick<
    AgentSummary,
    | "id"
    | "kind"
    | "status"
    | "archivedAt"
    | "pendingApprovals"
    | "createdAt"
    | "runStartedAt"
    | "startedBy"
  > & { readonly settledAt?: number };

/** What of a task the grouping reads: the Manager it is under, and whose it is. */
export type GroupedTask = Pick<TaskSummary, "manager" | "assignee">;

/** What else holds a finished agent in the sidebar, as the reader's window knows it. */
export interface AgentHolds {
  /** Whether the agent reads unread: a Manager's chat, else its task. */
  readonly unread: (agent: GroupedAgent) => boolean;
  /** The agents with a thread waiting on the reader. */
  readonly waiting: ReadonlySet<string>;
  /** The agents with a pull request open or a draft. */
  readonly pullRequestOpen: ReadonlySet<string>;
  /** The agent the window shows, which stands while it does; none while it shows none. */
  readonly shown: string | undefined;
}

/** The agents grouped: each Manager's agents by its id, and those under none the reader sees. */
export interface SidebarAgentGroups<Agent> {
  readonly byManager: ReadonlyMap<string, readonly Agent[]>;
  readonly other: readonly Agent[];
}

/** The statuses an agent works under. */
const WORKING: ReadonlySet<string> = new Set([AGENT_STATUS.STARTING, AGENT_STATUS.RUNNING]);

/** No agents, the same list each time. */
const NONE: readonly never[] = [];

/** Newest moved first, by id among those that moved at one instant, so the order never flickers. */
function newestMovedFirst(a: GroupedAgent, b: GroupedAgent): number {
  return agentLastMovedAt(b) - agentLastMovedAt(a) || a.id.localeCompare(b.id);
}

/** Whether `agent` is the reader's: its task's assignee, else its starter, is `readerId`; every agent is while the reader is not known. */
function agentIsReaders(
  agent: GroupedAgent,
  taskById: ReadonlyMap<string, GroupedTask>,
  readerId: string | undefined,
): boolean {
  if (readerId === undefined) return true;
  const assignee = agent.taskId === null ? undefined : taskById.get(agent.taskId)?.assignee;

  return (assignee ?? agent.startedBy)?.userId === readerId;
}

/** Whether `agent` stands in the sidebar's groups: unarchived, and at work, waiting, unread, with a pull request open, or shown. */
function agentStandsOpen(agent: GroupedAgent, holds: AgentHolds): boolean {
  if (agent.archivedAt !== undefined) return false;

  return (
    WORKING.has(agent.status) ||
    (agent.pendingApprovals?.length ?? 0) > 0 ||
    holds.waiting.has(agent.id) ||
    holds.pullRequestOpen.has(agent.id) ||
    holds.shown === agent.id ||
    holds.unread(agent)
  );
}

/**
 * The agents of `agents` that are the reader's and stand open, each under
 * the Manager it works under where `managerIds` names that Manager one the
 * reader sees, else under Other agents; newest moved first in each. A
 * Manager, and an agent `apart` names (pinned, or in a section), is in no
 * group.
 */
export function sidebarAgentGroups<Agent extends GroupedAgent>(input: {
  readonly agents: readonly Agent[];
  readonly managerIds: ReadonlySet<string>;
  readonly taskById: ReadonlyMap<string, GroupedTask>;
  readonly readerId: string | undefined;
  readonly holds: AgentHolds;
  readonly apart: ReadonlySet<string>;
}): SidebarAgentGroups<Agent> {
  const { managerIds, taskById, readerId, holds, apart } = input;
  const byManager = new Map<string, Agent[]>();
  const other: Agent[] = [];

  for (const agent of input.agents) {
    if (isManager(agent) || apart.has(agent.id)) continue;

    if (!agentIsReaders(agent, taskById, readerId) || !agentStandsOpen(agent, holds)) continue;
    const managerId = managerOfAgent(agent, taskById, managerIds);

    if (managerId === undefined || !managerIds.has(managerId)) {
      other.push(agent);
      continue;
    }

    const group = byManager.get(managerId);

    if (group === undefined) byManager.set(managerId, [agent]);
    else group.push(agent);
  }

  for (const group of byManager.values()) group.sort(newestMovedFirst);

  return { byManager, other: other.length === 0 ? NONE : other.sort(newestMovedFirst) };
}
