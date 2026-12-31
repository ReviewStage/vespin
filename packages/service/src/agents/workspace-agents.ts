import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  ARCHIVED_AGENTS,
  type ArchivedAgents,
  listWorkspaceAgents,
  type NewestTurnAsked,
  readAgent,
  readChosenIdHolder,
  readMessageableAgent,
  readVisibleAgent,
  taskNamesOf,
} from "@repo/database/models/agent-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_STATUS,
  LISTED_AGENT_STATUS,
  type ListedAgentStatus,
} from "@repo/features/agent-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/link-grammar";
import { taskStatusSchema } from "@repo/features/task-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { TURN_UNFINISHED } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Clock, Data, Effect, Option, Result, Schema } from "effect";
import { isRecord, TURN_STATUS, type UnparsedWireValue, wireUuidSchema } from "../core.js";
import { answerableAgents, viewerOf } from "./answer-reach.js";
import { listedStatusOf, statusOfStanding } from "./coder-host/status.js";
import { standingsReached } from "./coder-host/stop.js";
import { assigneeIdOf, memberLinkWrittenSchema } from "./task-assignee.js";
import { TASK_REF_INPUT } from "./task-ref.js";

export const WORKSPACE_AGENTS_LIST_LIMIT = 50;

export const COMPLETED_STATUS_WORDS =
  "completed means idle between turns, an agent never sent a message included";

export const PAUSED_STATUS_WORDS =
  "paused means its turn waits on a usage limit or an offline device, as waiting says";

const STATUS_SCAN_ROWS = 200;

const STATUS_SCAN_BATCHES = 10;

export const AGENT_LIST_INCLUDE = {
  ACTIVITY: "activity",
  FACE: "face",
} as const;

const AGENT_LIST_INCLUDES = Object.values(AGENT_LIST_INCLUDE);

export const AGENT_LIST_INCLUDE_WORDS =
  "include adds what is left out by default: activity, one line of what each agent last did; " +
  "face, a manager's picture.";

const AGENT_STATUSES = Object.values(LISTED_AGENT_STATUS);

const NEWEST_TURN_OF_STATUS = {
  [AGENT_STATUS.STARTING]: { statuses: [], none: true },
  [AGENT_STATUS.RUNNING]: { statuses: TURN_UNFINISHED, none: false },
  [LISTED_AGENT_STATUS.PAUSED]: { statuses: TURN_UNFINISHED, none: false },
  [AGENT_STATUS.COMPLETED]: { statuses: [TURN_STATUS.SETTLED], none: true },
  [AGENT_STATUS.FAILED]: { statuses: [TURN_STATUS.FAILED], none: true },
  [AGENT_STATUS.CANCELED]: {
    statuses: [TURN_STATUS.CANCELED, ...TURN_UNFINISHED],
    none: true,
  },
} as const satisfies Record<ListedAgentStatus, NewestTurnAsked>;

export const AGENT_LIST_FILTER_REFUSAL = {
  UNREADABLE:
    "Not run: narrow the list by a taskId, by a repository as owner/name, by words of an agent's title, its " +
    `task's name, or its repository of at most ${AGENT_BOUNDS.MAX_SEARCH_CHARS} characters, by archived, ` +
    `startedBy, manager, automation, automationId, a status of ${AGENT_STATUSES.join(", ")} or a list of ` +
    "them, a task status, or a pullRequest (its repository as " +
    "owner/name and its number), page it by an offset of 0 or more, and add to it by an include " +
    `list of ${AGENT_LIST_INCLUDES.join(" or ")}.`,
  THIS_TASK_KEY:
    "Not run: list_agents takes no thisTask; pass your own task's id, the taskId your " +
    "instructions name, as taskId.",
  MINE_KEY:
    "Not run: list_agents takes no mine; pass the developer you work for as startedBy, by the " +
    "mention link your instructions name for them.",
  STATUS_SCAN_SPENT:
    `Not run: a status list reads at most ${STATUS_SCAN_ROWS * STATUS_SCAN_BATCHES} agents to ` +
    "find a page; ask for an earlier offset, or narrow it by a taskId, a repository, words, " +
    "startedBy, manager, or archived.",
  NO_MEMBER:
    "Not run: startedBy names no person; name a member by their mention link, " +
    "`[@Name](…/person/<id>)`, or its address alone.",
} as const;

export const AGENT_LIST_INPUT = Schema.Struct({
  taskId: Schema.optionalKey(
    describeWire(TASK_REF_INPUT, "Only agents on this task, by its id or key, such as ACME-42."),
  ),
  words: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(AGENT_BOUNDS.MAX_SEARCH_CHARS)),
      "Only agents whose title, task's name, repository, or (for a Manager) instructions hold each of " +
        "these words, so a project's name finds its Manager and tasks.",
    ),
  ),
  repository: Schema.optionalKey(
    describeWire(
      githubRepositoryFullNameSchema,
      "Only agents working in this repository, as owner/name.",
    ),
  ),
  archived: Schema.optionalKey(
    describeWire(Schema.Boolean, "true for only archived agents, false for only the others."),
  ),
  startedBy: Schema.optionalKey(
    describeWire(
      memberLinkWrittenSchema,
      "Only agents this member started, by their mention link, `[@Name](…/person/<id>)`.",
    ),
  ),
  manager: Schema.optionalKey(
    describeWire(Schema.Boolean, "true for only Managers, false for only coding agents."),
  ),
  automation: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "true for only agents an automation started, false for only the others.",
    ),
  ),
  automationId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      `Only agents this automation started, by its id from ${AGENT_TOOL.LIST_AUTOMATIONS}.`,
    ),
  ),
  status: Schema.optionalKey(
    describeWire(
      Schema.Array(Schema.Literals(AGENT_STATUSES)).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(AGENT_STATUSES.length),
      ),
      `Only agents of these statuses; ${COMPLETED_STATUS_WORDS}, and ${PAUSED_STATUS_WORDS}.`,
    ),
  ),
  taskStatus: Schema.optionalKey(
    describeWire(taskStatusSchema, "Only agents on a task of this status."),
  ),
  pullRequest: Schema.optionalKey(
    describeWire(
      Schema.Struct({
        repository: githubRepositoryFullNameSchema,
        number: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      }),
      "Only agents that opened this pull request or work on its branch; repository is owner/name.",
    ),
  ),
  offset: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      "The nextOffset an earlier list answered, for its next page.",
    ),
  ),
  include: Schema.optionalKey(
    describeWire(
      Schema.Array(Schema.Literals(AGENT_LIST_INCLUDES)).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(AGENT_LIST_INCLUDES.length),
      ),
      "What to add to each agent: activity for one line of what it last did, face for a " +
        "manager's picture; leave it out for neither.",
    ),
  ),
});

const readFilter = Schema.decodeUnknownResult(AGENT_LIST_INPUT);

export interface AgentTask {
  readonly id: string;
  readonly name: string;
}

export interface WorkspaceAgents {
  readonly agents: readonly Agent[];
  readonly taskOf: (agent: Agent) => AgentTask | null;
  readonly nextOffset: number | null;
}

export interface AgentListFilter
  extends Omit<typeof AGENT_LIST_INPUT.Type, "taskId" | "startedBy" | "offset"> {
  readonly taskId?: string | undefined;
  readonly startedBy?: string;
  readonly offset: number;
}

export const RETIRED_LIST_KEYS = [
  { key: "thisTask", refusal: AGENT_LIST_FILTER_REFUSAL.THIS_TASK_KEY },
  { key: "mine", refusal: AGENT_LIST_FILTER_REFUSAL.MINE_KEY },
] as const;

export function listedFilter(input: UnparsedWireValue): Result.Result<AgentListFilter, string> {
  const retired = isRecord(input)
    ? RETIRED_LIST_KEYS.find(({ key }) => input[key] !== undefined)
    : undefined;

  if (retired !== undefined) return Result.fail(retired.refusal);
  const read = readFilter(input);

  if (Result.isFailure(read)) return Result.fail(AGENT_LIST_FILTER_REFUSAL.UNREADABLE);
  const { offset, startedBy, ...narrowed } = read.success;
  const starter = startedBy === undefined ? undefined : assigneeIdOf(startedBy);

  if (startedBy !== undefined && starter === undefined) {
    return Result.fail(AGENT_LIST_FILTER_REFUSAL.NO_MEMBER);
  }

  return Result.succeed({
    ...narrowed,
    ...(starter === undefined ? undefined : { startedBy: starter }),
    offset: offset ?? 0,
  });
}

function archivedAgentsOf(archived: boolean | undefined): ArchivedAgents {
  if (archived === undefined) return ARCHIVED_AGENTS.INCLUDE;

  return archived ? ARCHIVED_AGENTS.ONLY : ARCHIVED_AGENTS.EXCLUDE;
}

export interface ListedPage<A> {
  readonly page: readonly A[];
  readonly nextOffset: number | null;
}

export function listedPage<A>(listed: readonly A[], offset: number, bound: number): ListedPage<A> {
  return {
    page: listed.slice(0, bound),
    nextOffset: listed.length > bound ? offset + bound : null,
  };
}

function newestTurnOf(statuses: readonly ListedAgentStatus[]): NewestTurnAsked {
  const asked = statuses.map((status) => NEWEST_TURN_OF_STATUS[status]);

  return {
    statuses: [...new Set(asked.flatMap((each) => each.statuses))],
    none: asked.some((each) => each.none),
  };
}

export class StatusScanSpent extends Data.TaggedError("StatusScanSpent") {}

const standingIn = (
  caller: Agent | undefined,
  rows: readonly Agent[],
  statuses: ReadonlySet<ListedAgentStatus>,
) =>
  Effect.gen(function* () {
    const agents = yield* answerableAgents(viewerOf(caller), rows);

    const standingOf = yield* standingsReached(
      agents.map((agent) => agent.conversationId),
      agents.map(({ id, conversationId }) => ({ id, conversationId })),
    );

    const now = yield* Clock.currentTimeMillis;

    return agents.filter((agent) => {
      const standing = standingOf(agent.conversationId);

      return statuses.has(listedStatusOf(statusOfStanding(agent, standing, now), standing.turn));
    });
  });

const listedOf = (
  userId: string,
  workspaceId: string,
  caller: Agent | undefined,
  filter: AgentListFilter,
): Effect.Effect<readonly Agent[], StoreFailure | StatusScanSpent, DatabaseServices> => {
  const { taskId, archived, status, offset, include: _include, ...narrowed } = filter;

  const asked = {
    ...narrowed,
    ...(taskId === undefined ? undefined : { taskId }),
    archived: archivedAgentsOf(archived),
    ...(caller === undefined
      ? undefined
      : {
          except: caller.id,
          around: {
            agentId: caller.id,
            taskId: caller.taskId,
            startedByAgentId: caller.startedByAgentId,
          },
        }),
  };

  const wanted = WORKSPACE_AGENTS_LIST_LIMIT + 1;

  if (status === undefined) {
    return listWorkspaceAgents(userId, workspaceId, {
      ...asked,
      offset,
      limit: wanted,
    });
  }

  const statuses = new Set(status);
  const newestTurn = newestTurnOf(status);

  return Effect.gen(function* () {
    const matching: Agent[] = [];

    for (let batch = 0; batch < STATUS_SCAN_BATCHES; batch += 1) {
      const rows = yield* listWorkspaceAgents(userId, workspaceId, {
        ...asked,
        newestTurn,
        offset: batch * STATUS_SCAN_ROWS,
        limit: STATUS_SCAN_ROWS,
      });

      matching.push(...(yield* standingIn(caller, rows, statuses)));

      if (rows.length < STATUS_SCAN_ROWS || matching.length >= offset + wanted) {
        return matching.slice(offset, offset + wanted);
      }
    }

    return yield* new StatusScanSpent();
  });
};

export const workspaceAgentsOf = (
  userId: string,
  workspaceId: string,
  caller: Agent | undefined,
  filter: AgentListFilter,
): Effect.Effect<WorkspaceAgents, StoreFailure | StatusScanSpent, DatabaseServices> =>
  Effect.gen(function* () {
    const listed = yield* listedOf(userId, workspaceId, caller, filter);

    const { page: agents, nextOffset } = listedPage(
      listed,
      filter.offset,
      WORKSPACE_AGENTS_LIST_LIMIT,
    );

    const names = yield* taskNamesOf(
      userId,
      agents.flatMap((agent) => (agent.taskId === null ? [] : [agent.taskId])),
    );

    const taskOf = ({ taskId }: Agent): AgentTask | null => {
      const named = taskId === null ? undefined : names.get(taskId);

      return taskId === null || named === undefined ? null : { id: taskId, ...named };
    };

    return { agents, taskOf, nextOffset };
  });

export const workspaceAgent = (
  userId: string,
  workspaceId: string,
  agentId: string,
  callerId: string | undefined,
): Effect.Effect<Option.Option<Agent>, StoreFailure, DatabaseServices> =>
  Effect.map(
    agentId === callerId ? readAgent(userId, agentId) : readVisibleAgent(userId, agentId),
    (found) => Option.filter(found, (agent) => agent.organizationId === workspaceId),
  );

export const workspaceMessageableAgent = (
  userId: string,
  workspaceId: string,
  agentId: string,
  sender: Pick<Agent, "kind" | "isPrivate">,
): Effect.Effect<Option.Option<Agent>, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const found = yield* readMessageableAgent(userId, agentId);
    const inWorkspace = (agent: Agent) => agent.organizationId === workspaceId;

    if (Option.isSome(found) || sender.kind !== AGENT_KIND.MANAGER || sender.isPrivate) {
      return Option.filter(found, inWorkspace);
    }

    return Option.filter(
      yield* readChosenIdHolder(agentId),
      (agent) => inWorkspace(agent) && isChiefOfStaff(agent),
    );
  });

export const agentTaskOf = (
  userId: string,
  agent: Agent,
): Effect.Effect<AgentTask | null, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const { taskId } = agent;

    if (taskId === null) return null;
    const named = (yield* taskNamesOf(userId, [taskId])).get(taskId);

    return named === undefined ? null : { id: taskId, ...named };
  });

export interface AgentTaskReading {
  readonly task: AgentTask | null;
  readonly onYourTask?: boolean;
}
