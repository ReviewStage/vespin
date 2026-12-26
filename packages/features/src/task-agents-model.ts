import { continuedByIds } from "./agent-continue-model.js";
import { agentAtWork } from "./agent-status.js";
import {
  AGENT_FAILURE,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentPullRequest,
  type AgentStatus,
  type AgentSummary,
  type ListedAgent,
  PULL_REQUEST_STATE,
  pullRequestAuthorOf,
} from "./agent-wire.js";
import { type NumberedAddress, pullRequestAddressOf } from "./link-grammar.js";
import type { TaskAgentsSummary, TaskPullRequestLine, TaskPullRequests } from "./task-wire.js";
import { countWords, TERM } from "./words.js";

export const TASK_AGENTS_STATUS = {
  FAILED: "failed",
  WORKING: "working",
  PULL_REQUEST: "pull-request",
  NONE: "none",
} as const;

export type TaskAgentsStatus =
  | { readonly kind: typeof TASK_AGENTS_STATUS.FAILED }
  | { readonly kind: typeof TASK_AGENTS_STATUS.WORKING }
  | {
      readonly kind: typeof TASK_AGENTS_STATUS.PULL_REQUEST;
      readonly pullRequest: Pick<TaskPullRequestLine, "state" | "queued">;
    }
  | { readonly kind: typeof TASK_AGENTS_STATUS.NONE };

const NO_STATUS: TaskAgentsStatus = { kind: TASK_AGENTS_STATUS.NONE };

const PULL_REQUEST_ORDER = [
  new Set<TaskPullRequestLine["state"]>([PULL_REQUEST_STATE.OPEN, PULL_REQUEST_STATE.DRAFT]),
  new Set<TaskPullRequestLine["state"]>([PULL_REQUEST_STATE.MERGED]),
  new Set<TaskPullRequestLine["state"]>([PULL_REQUEST_STATE.CLOSED]),
] as const;

function rankOf(pullRequest: Pick<TaskPullRequestLine, "state">): number {
  return PULL_REQUEST_ORDER.findIndex((states) => states.has(pullRequest.state));
}

export function inPullRequestOrder<Item>(
  items: readonly Item[],
  pullRequestOf: (item: Item) => Pick<TaskPullRequestLine, "state">,
): readonly Item[] {
  return items.toSorted((a, b) => rankOf(pullRequestOf(a)) - rankOf(pullRequestOf(b)));
}

function markedPullRequest<PullRequest extends Pick<TaskPullRequestLine, "state">>(
  pullRequests: readonly PullRequest[],
): PullRequest | undefined {
  for (const states of PULL_REQUEST_ORDER) {
    const found = pullRequests.find((each) => states.has(each.state));

    if (found !== undefined) return found;
  }

  return undefined;
}

export function standingFailures(
  agents: readonly {
    readonly createdAt: number;
    readonly status: AgentStatus;
    readonly at: number | undefined;
    readonly failure: AgentFailure | undefined;
  }[],
  latestStart: number,
): number {
  return agents.filter(
    ({ createdAt, status, at, failure }) =>
      status === AGENT_STATUS.FAILED &&
      failure !== AGENT_FAILURE.PLAN_LIMIT &&
      (at ?? createdAt) >= latestStart,
  ).length;
}

type OrderedAgent = Pick<ListedAgent, "id" | "taskId" | "status" | "createdAt" | "archivedAt">;

export function newestStarted(
  a: { readonly createdAt: number; readonly id: string },
  b: { readonly createdAt: number; readonly id: string },
): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function workingFirst(a: OrderedAgent, b: OrderedAgent): number {
  const working = Number(agentAtWork(b.status)) - Number(agentAtWork(a.status));

  return working === 0 ? newestStarted(a, b) : working;
}

export function agentsOfTask<Agent extends OrderedAgent>(
  agents: readonly Agent[] | undefined,
  taskId: string,
): readonly Agent[] {
  return (agents ?? [])
    .filter((agent) => agent.taskId === taskId && agent.archivedAt === undefined)
    .toSorted(workingFirst);
}

export function taskAgentsWorking(
  listed: readonly OrderedAgent[] | undefined,
  task: { readonly id: string; readonly agents?: Pick<TaskAgentsSummary, "working"> | undefined },
): number {
  if (listed === undefined) return task.agents?.working ?? 0;

  return agentsOfTask(listed, task.id).filter((agent) => agentAtWork(agent.status)).length;
}

export function agentMovedAt(
  agent: Pick<ListedAgent, "status" | "runStartedAt" | "settledAt">,
): number | undefined {
  return agentAtWork(agent.status) ? agent.runStartedAt : agent.settledAt;
}

export function agentLastMovedAt(
  agent: Pick<ListedAgent, "status" | "runStartedAt" | "settledAt" | "createdAt">,
): number {
  return agentMovedAt(agent) ?? agent.runStartedAt ?? agent.createdAt;
}

export function pullRequestsOfTask(
  listed: readonly TaskPullRequests[] | undefined,
  taskId: string,
): readonly TaskPullRequestLine[] {
  return listed?.find((each) => each.taskId === taskId)?.pullRequests ?? [];
}

export function agentMarkedPullRequest<PullRequest extends Pick<TaskPullRequestLine, "state">>(
  pullRequests: readonly PullRequest[],
): PullRequest | undefined {
  return markedPullRequest(pullRequests);
}

export function otherRepositoryPullRequests<
  PullRequest extends Pick<AgentPullRequest, "state" | "url">,
>(
  pullRequests: readonly PullRequest[],
  own: string,
): readonly { readonly address: NumberedAddress; readonly pullRequest: PullRequest }[] {
  const drawn = new Set([own.toLowerCase()]);

  return inPullRequestOrder(pullRequests, (each) => each).flatMap((pullRequest) => {
    const address = pullRequestAddressOf(pullRequest.url);
    const repository = address?.repository.toLowerCase();

    if (address === undefined || repository === undefined || drawn.has(repository)) return [];
    drawn.add(repository);

    return [{ address, pullRequest }];
  });
}

export function taskAgentsStatus(
  agents: TaskAgentsSummary | undefined,
  pullRequests: readonly TaskPullRequestLine[],
): TaskAgentsStatus {
  if (agents === undefined) return NO_STATUS;

  if ((agents.failed ?? 0) > 0) return { kind: TASK_AGENTS_STATUS.FAILED };

  if (agents.working > 0) return { kind: TASK_AGENTS_STATUS.WORKING };
  const pullRequest = markedPullRequest(pullRequests);

  return pullRequest === undefined
    ? NO_STATUS
    : { kind: TASK_AGENTS_STATUS.PULL_REQUEST, pullRequest };
}

export function inAgentListOrder<Entry>(
  entries: readonly Entry[],
  agentOf: (entry: Entry) => Pick<ListedAgent, "createdAt"> | undefined,
): readonly Entry[] {
  const started = (entry: Entry) => agentOf(entry)?.createdAt ?? 0;

  return entries.toSorted((a, b) => started(a) - started(b));
}

type TreeAgent = Pick<
  AgentSummary,
  "id" | "status" | "startedByAgentId" | "from" | "continuedBy"
> & {
  readonly turn?: { readonly failure?: AgentFailure };
};

export interface StartedAgentsStanding {
  readonly working: number;
  readonly failed: number;
}

export const STARTED_STANDING = {
  WORKING: "working",
  FAILED: "failed",
} as const;

export type StartedStanding = (typeof STARTED_STANDING)[keyof typeof STARTED_STANDING];

export function startedShown(count: number, standing: StartedStanding): string {
  return `${count} ${standing}`;
}

export function startedHeard(count: number, standing: StartedStanding): string {
  const agents = countWords(count, TERM.AGENT);

  if (standing === STARTED_STANDING.FAILED) return `${agents} it started failed`;

  return `${agents} it started ${count === 1 ? "is" : "are"} working`;
}

export function agentFailedByFault(
  agent: Pick<TreeAgent, "id" | "status" | "turn" | "continuedBy">,
): boolean {
  return (
    agent.status === AGENT_STATUS.FAILED &&
    agent.turn?.failure !== AGENT_FAILURE.PLAN_LIMIT &&
    continuedByIds(agent, undefined, undefined).length === 0
  );
}

export interface AgentTreeRow<Entry> {
  readonly entry: Entry;
  readonly depth: number;
  readonly started?: StartedAgentsStanding | undefined;
  readonly folded?: readonly Entry[] | undefined;
}

function listedStarter(
  agent: TreeAgent,
  listed: ReadonlySet<string>,
  continuedBy: ReadonlyMap<string, string>,
): string | undefined {
  let starter = agent.startedByAgentId;

  while (starter !== undefined && !listed.has(starter)) starter = continuedBy.get(starter);

  return starter === agent.id ? undefined : starter;
}

function closesLoop(id: string, starters: ReadonlyMap<string, string>): boolean {
  const passed = new Set<string>();

  for (let up = starters.get(id); up !== undefined; up = starters.get(up)) {
    if (up === id || passed.has(up)) return true;
    passed.add(up);
  }

  return false;
}

export function agentTree<Entry>(
  ordered: readonly Entry[],
  agentOf: (entry: Entry) => TreeAgent | undefined,
  open: (agentId: string) => boolean,
): readonly AgentTreeRow<Entry>[] {
  const listed = new Set<string>();
  const continuedBy = new Map<string, string>();

  for (const entry of ordered) {
    const agent = agentOf(entry);

    if (agent === undefined) continue;
    listed.add(agent.id);

    if (agent.from !== undefined && agent.from.messageId === undefined) {
      continuedBy.set(agent.from.agentId, agent.id);
    }
  }

  const starters = new Map<string, string>();

  for (const entry of ordered) {
    const agent = agentOf(entry);
    const starter = agent === undefined ? undefined : listedStarter(agent, listed, continuedBy);

    if (agent !== undefined && starter !== undefined) starters.set(agent.id, starter);
  }

  const under = new Map<string, Entry[]>();
  const tops: Entry[] = [];

  for (const entry of ordered) {
    const id = agentOf(entry)?.id;
    const starter = id === undefined ? undefined : starters.get(id);

    if (id === undefined || starter === undefined || closesLoop(id, starters)) tops.push(entry);
    else under.set(starter, [...(under.get(starter) ?? []), entry]);
  }

  const kidsOf = (entry: Entry) => {
    const id = agentOf(entry)?.id;

    return (id === undefined ? undefined : under.get(id)) ?? [];
  };

  const everyUnder = (entry: Entry): Entry[] => [entry, ...kidsOf(entry).flatMap(everyUnder)];
  const rank = new Map(ordered.map((entry, at) => [entry, at]));

  const first = (entry: Entry): number =>
    Math.min(rank.get(entry) ?? 0, ...kidsOf(entry).map(first));

  const firsts = new Map(tops.map((top) => [top, first(top)]));
  const rows: AgentTreeRow<Entry>[] = [];

  const draw = (entry: Entry, depth: number) => {
    const kids = kidsOf(entry);
    const id = agentOf(entry)?.id;

    if (kids.length === 0) {
      rows.push({ entry, depth });

      return;
    }

    const nested = kids.flatMap(everyUnder).flatMap((kid) => agentOf(kid) ?? []);

    const started = {
      working: nested.filter((agent) => agentAtWork(agent.status)).length,
      failed: nested.filter(agentFailedByFault).length,
    };

    if (id !== undefined && open(id)) {
      rows.push({ entry, depth, started });

      for (const kid of kids) draw(kid, depth + 1);

      return;
    }

    rows.push({ entry, depth, started, folded: kids.flatMap(everyUnder) });
  };

  for (const top of tops.toSorted((a, b) => (firsts.get(a) ?? 0) - (firsts.get(b) ?? 0))) {
    draw(top, 0);
  }

  return rows;
}

export const RUNS_ON_WORDS = {
  LABEL: "Machine",
  CLOUD: "Cloud",
  ONLINE: "Online",
  OFFLINE: "Offline",
  UNKNOWN: "Can't check status",
  CHECKING: "Checking",
  SETTING_UP: "Setting up",
  SETUP_INTERRUPTED: "Setup interrupted",
  FAILED: "Failed",
  REMOVED: "Removed device",
  NO_MATCH: "No devices match",
} as const;

export const SANDBOX_RESET_WORDS = {
  TITLE: "Reset sandbox?",
  BODY: "Any running turn stops, and files not pushed to GitHub are deleted. The chat is kept, and the next message opens a new sandbox.",
  VERB: "Reset sandbox",
  RUNNING: "Resetting",
  DONE: "Sandbox reset",
} as const;

export function offersSandboxReset(agent: Pick<AgentSummary, "machine" | "archivedAt">): boolean {
  return agent.machine !== AGENT_MACHINE.DEVICE && agent.archivedAt === undefined;
}

type RunsOnMac = NonNullable<AgentSummary["mac"]>;

export function agentRunsOnWords(
  agent: Pick<AgentSummary, "machine" | "mac">,
  deviceName: (mac: RunsOnMac) => string = (mac) => mac.name,
): string {
  if (agent.machine !== AGENT_MACHINE.DEVICE) return RUNS_ON_WORDS.CLOUD;

  return agent.mac === undefined ? RUNS_ON_WORDS.REMOVED : deviceName(agent.mac);
}

const PULL_REQUEST_RANK = {
  [PULL_REQUEST_STATE.OPEN]: 0,
  [PULL_REQUEST_STATE.DRAFT]: 0,
  [PULL_REQUEST_STATE.MERGED]: 1,
  [PULL_REQUEST_STATE.CLOSED]: 2,
} as const satisfies Record<TaskPullRequestLine["state"], number>;

export interface AgentPullRequests {
  readonly agentId: string;
  readonly pullRequests: readonly AgentPullRequest[];
}

export function taskPullRequestLines(
  newestFirst: readonly AgentPullRequests[],
): readonly TaskPullRequestLine[] {
  const lines = new Map<string, TaskPullRequestLine>();

  for (const { agentId, pullRequests } of newestFirst) {
    for (const published of pullRequests) {
      if (lines.has(published.url)) continue;
      const { number, title, state, checks, additions, deletions, url } = published;
      lines.set(url, {
        number,
        title,
        state,
        checks,
        additions,
        deletions,
        url,
        agentId,
        ...(published.queued === true ? { queued: true } : undefined),
        ...pullRequestAuthorOf(published),
      });
    }
  }

  return [...lines.values()].toSorted(
    (a, b) => PULL_REQUEST_RANK[a.state] - PULL_REQUEST_RANK[b.state],
  );
}
