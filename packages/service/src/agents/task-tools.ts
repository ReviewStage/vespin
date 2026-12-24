import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import {
  readTask,
  type TaskAssigneeNotMember,
  type TaskIdTaken,
  type TaskManagerRefused,
} from "@repo/database/models/task-store";
import { turnMemberAsker } from "@repo/database/models/turn-asker";
import { isManagerMember, isWorkspaceMember } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  DESCRIPTION_ACTOR,
  TASK_BOUNDS,
  TASK_CREATE_RELATION_KIND,
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskCreateRelation,
  type TaskOrigin,
  type TaskSummary,
  taskPrioritySchema,
  taskStatusSchema,
} from "@repo/features/task-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Match, Option, Predicate, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, type WireRecord } from "../core.js";
import { SERVER_TASK_SOURCE } from "../events/server-events.js";
import type { HostedRefusal } from "../http/http-effect.js";
import {
  createTaskAsked,
  type TaskCreateAsked,
  type TaskCreateRelationRefused,
} from "../tasks/task-create-relation.js";
import { followerReadingsOf } from "../tasks/task-following.js";
import {
  AGENT_TOOL_REFUSAL,
  type AgentCall,
  type AgentReadCall,
  type AgentToolServices,
  agentToolRejected,
  answerableManagersOf,
  callerAgent,
  callerUserId,
  callerWorkspace,
  FROM_MESSAGE_INPUT,
  isYourTaskOf,
  NAME_WORDS,
  orStoreRefusal,
  repositoryRefusalWords,
  TASK_PRIORITY_WORDS,
  taskStandingOf,
  textChunkFrom,
} from "./agent-tools.js";
import {
  answerReachOf,
  answers,
  onPrivateSide,
  privateToAnother,
  REACHED_ROW,
  taskWriteRefusal,
} from "./answer-reach.js";
import { calledId } from "./called-id.js";
import {
  causeOfCall,
  causeRequesterOf,
  fromMessageOfCause,
  type WorkCause,
} from "./coder-host/from-message.js";
import { REUSE_FIRST_WORDS } from "./coder-host/manager-match.js";
import { assigneeIdOf, TASK_ASSIGNEE_INPUT } from "./task-assignee.js";
import { TASK_IDS, taskBlockReadings } from "./task-block-changes.js";
import { managerIdOf, TASK_MANAGER_INPUT } from "./task-manager.js";
import {
  TASK_REF_INPUT,
  TASK_REF_MISS,
  TASK_REF_WORDS,
  type TaskRefMiss,
  taskIdOfInput,
  taskIdOfRef,
  taskIdsOfInput,
} from "./task-ref.js";
import { workspaceNamingOf } from "./written-mentions.js";

export const DESCRIPTION_TEXT_READ_CHARS = 40_000;

export const READ_TASK_REFUSAL = {
  UNREADABLE:
    `Not read: name the task in taskId by the id ${AGENT_TOOL.LIST_TASKS} answered or by its ` +
    "key, such as ACME-42; offset, where given, is a whole number from 0.",
  NO_TASK:
    "Not read: no task of your workspace has that id or key; " +
    `${AGENT_TOOL.LIST_TASKS} names them.`,
  STORE: "Not read: the task could not be read just now. The call may be made again.",
} as const;

export function readTaskOtherPrefixRefusal(miss: { prefix: string; key: string }): string {
  return (
    `Not read: that key names no task of your workspace, whose keys open with ${miss.prefix}-; ` +
    `name the task in taskId by a key such as ${miss.key}, or by the id ${AGENT_TOOL.LIST_TASKS} answered.`
  );
}

const READ_TASK_INPUT = Schema.Struct({
  taskId: describeWire(
    TASK_REF_INPUT,
    `The task to read, by the id ${AGENT_TOOL.LIST_TASKS} answered or by its key, such as ` +
      "ACME-42, whose prefix must be its workspace's.",
  ),
  offset: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      "How many of the description's characters to pass over: the nextOffset an earlier read " +
        "answered, to read on from there; leave it out for the start.",
    ),
  ),
});

const readTaskAsked = Schema.decodeUnknownResult(READ_TASK_INPUT);

export const READ_TASK_TOOL = {
  name: AGENT_TOOL.READ_TASK,
  description:
    "Read one task of your workspace by its id or its key, a teammate's included: its " +
    "key, name, status, priority, assignee, the Manager it is under (null for none), " +
    "repository, who started it (startedBy, and startedByUserId to " +
    "link them by), whether it is the task you work on, the brief the developer started it with, " +
    "the tasks it is blocked by and the tasks it blocks, its followers, " +
    `and its description as last saved, at most ${DESCRIPTION_TEXT_READ_CHARS} characters a read, cut after a ` +
    "line where one ends within them. Where the description's nextOffset is not null, more is " +
    "left: call again with offset: nextOffset for the rest. Read one " +
    "before you start an agent on it, or to learn what another task is about.",
  inputSchema: READ_TASK_INPUT,
} as const;

function readTaskMissRefusal(miss: TaskRefMiss): WireRecord {
  return agentToolRejected(
    Match.value(miss).pipe(
      Match.discriminatorsExhaustive("kind")({
        [TASK_REF_MISS.UNREADABLE]: () => READ_TASK_REFUSAL.UNREADABLE,
        [TASK_REF_MISS.NO_TASK]: () => READ_TASK_REFUSAL.NO_TASK,
        [TASK_REF_MISS.OTHER_PREFIX]: readTaskOtherPrefixRefusal,
      }),
    ),
  );
}

export function runReadTask(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const asked = readTaskAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(READ_TASK_REFUSAL.UNREADABLE));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) {
        return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      }

      const userId = callerUserId(call.caller);

      const taskId = yield* taskIdOfRef(userId, workspace.value, asked.success.taskId);

      if (Result.isFailure(taskId)) return readTaskMissRefusal(taskId.failure);

      const stored = yield* readTask(yield* memberDb(userId), taskId.success);

      if (Option.isNone(stored) || stored.value.task.workspaceId !== workspace.value) {
        return agentToolRejected(READ_TASK_REFUSAL.NO_TASK);
      }

      const { task, ownerId, githubAccess, isPrivate, privateManagerId, text, saved, brief } =
        stored.value;

      const reach = answerReachOf(callerAgent(call.caller));

      const reached = {
        kind: REACHED_ROW.TASK,
        id: task.id,
        githubAccess,
        ownerId,
        repository: task.repository,
        isPrivate,
        privateManagerId,
      };

      if (!answers(reach, reached)) {
        return agentToolRejected(READ_TASK_REFUSAL.NO_TASK);
      }

      const { step, name } = yield* workspaceNamingOf(userId, workspace.value);

      const description = textChunkFrom(
        text,
        asked.success.offset ?? 0,
        DESCRIPTION_TEXT_READ_CHARS,
      );

      const blocks = yield* taskBlockReadings(userId, task, reach);

      const followers = yield* followerReadingsOf(userId, [task.id]);
      const managers = yield* answerableManagersOf(call.caller, [task]);

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        task: {
          id: task.id,
          ...taskStandingOf(task, { step, name, managers }),
          name: task.name,
          repository: task.repository ?? null,
          startedBy: task.createdBy?.name ?? null,
          startedByUserId: task.createdBy?.userId ?? null,
          ...isYourTaskOf(call.caller, task.id),
          brief: brief ?? null,
          ...blocks,
          followers: (followers.get(task.id) ?? []).map((follower) => ({ ...follower })),
        },
        description: { ...description, saved },
      };
    }),
    READ_TASK_REFUSAL.STORE,
  );
}

export const CREATE_TASK_REFUSAL = {
  UNREADABLE:
    `Not made: give a name of at most ${TASK_BOUNDS.MAX_NAME_CHARS} characters, a repository as ` +
    `owner/name or null for none, a brief of at most ` +
    `${TASK_BOUNDS.MAX_BRIEF_CHARS} characters or none, a description of at most ` +
    `${TASK_BOUNDS.MAX_BODY_CHARS} characters or none, a status ` +
    `(${Object.values(TASK_STATUS).join(", ")}), a priority ` +
    `(${Object.values(TASK_PRIORITY).join(", ")}) or none, an assignee as a member's ` +
    "mention link or none, a manager as a Manager's agent mention link or none, a parent task " +
    `by the id ${AGENT_TOOL.LIST_TASKS} answered or its key, ` +
    "or none, and subTaskIds, blockedBy, and blocks as lists of such ids or keys, or none.",
  NO_REPOSITORY:
    "Not made: repository is required for a task with no parentTaskId or subTaskIds; give the " +
    "repository its agents work in as owner/name, or null for none.",
  NO_STATUS:
    "Not made: status is required; give where the task stands, one of " +
    `${Object.values(TASK_STATUS).join(", ")}, such as ${TASK_STATUS.TODO} for work to start ` +
    `or ${TASK_STATUS.BACKLOG} for work filed for later.`,
  NOT_MEMBER:
    "Not made: that assignee is no member of the workspace, or not of the private Manager the task is " +
    "under, or names no person; name a member by " +
    `the mention link ${AGENT_TOOL.LIST_TASKS} hands you, or leave it out for no one.`,
  NOT_MANAGER:
    "Not made: that manager is no unarchived Manager of the workspace, or names no agent; name " +
    `one by its id or agent mention link as ${AGENT_TOOL.LIST_AGENTS} or ` +
    `${AGENT_TOOL.LIST_TASKS} hands you, or null for none.`,
  PRIVATE_MANAGER:
    "Not made: a task you make stands under your own private Manager; leave manager out.",
  NO_PARENT: `Not made: no task of your workspace has that id to be its parent; ${AGENT_TOOL.LIST_TASKS} names them.`,
  PARENT_REPOSITORY:
    "Not made: a child task always works in its parent's repository; leave repository out to " +
    "take the parent's, or make it with no parent to work in another.",
  NO_RELATED:
    "Not made: a task named in subTaskIds, blockedBy, or blocks is no task of your workspace, so " +
    `it is none you can join to this one; ${AGENT_TOOL.LIST_TASKS} names them.`,
  CHILD_REPOSITORY:
    "Not made: a task always works in its sub-tasks' repository; leave repository out to take " +
    "theirs, and name in subTaskIds only tasks that work in one repository.",
  PARENT_HELD:
    "Not made: a task named in subTaskIds has a parent already, which a new task never takes " +
    "the place of; give that parent as parentTaskId to make the new task its sibling, or leave " +
    "that task out.",
  RELATION_CYCLE:
    "Not made: that would close a cycle, since a task it would block already blocks a blocker, " +
    "or a task named in subTaskIds stands above its parent, directly or through other tasks; " +
    "take away the relation that runs the other way first.",
  RENAMED_DESCRIPTION:
    "Not made: the task's starting text is now named description, not plan; call again with the " +
    "same text as description.",
  RENAMED_RELATION:
    "Not made: create_task takes no relation now; name the other task in parentTaskId for " +
    `${TASK_CREATE_RELATION_KIND.SUB_TASK_OF}, subTaskIds for ${TASK_CREATE_RELATION_KIND.PARENT_OF}, ` +
    `blockedBy for ${TASK_CREATE_RELATION_KIND.BLOCKED_BY}, or blocks for ` +
    `${TASK_CREATE_RELATION_KIND.BLOCKS}, and call again.`,
  ID_TAKEN:
    "Not made: the id this call gives its task is already taken, and the same call again takes " +
    "the same id; change the name or description and call again.",
  STORE: "Not run: the task could not be saved just now. The call may be made again.",
} as const;

const CREATE_TASK_FIELDS_BEFORE = {
  name: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(TASK_BOUNDS.MAX_NAME_CHARS)),
    `The task's name, as the developer would name it in the sidebar: ${NAME_WORDS.TASK}.`,
  ),
  repository: Schema.optionalKey(
    describeWire(
      Schema.NullOr(githubRepositoryFullNameSchema),
      "The GitHub repository its agents work in, as owner/name, which the workspace's GitHub " +
        "installation must reach, or null for none; required, but left out where you give a " +
        "parentTaskId or subTaskIds, whose repository it takes.",
    ),
  ),
  brief: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isMaxLength(TASK_BOUNDS.MAX_BRIEF_CHARS)),
      `The developer's own words about the task, which ${PRODUCT_NAME} is handed when they open a call on ` +
        "it; their words where they gave them, left out otherwise.",
    ),
  ),
};

const CREATE_TASK_FIELDS_AFTER = {
  status: describeWire(
    taskStatusSchema,
    "Where the task stands: todo for work to start, backlog for work filed for later.",
  ),
  priority: Schema.optionalKey(describeWire(taskPrioritySchema, TASK_PRIORITY_WORDS)),
  assignee: Schema.optionalKey(TASK_ASSIGNEE_INPUT),
  manager: Schema.optionalKey(TASK_MANAGER_INPUT),
  parentTaskId: Schema.optionalKey(
    describeWire(
      TASK_REF_INPUT,
      `The task to make it a child of, by ${TASK_REF_WORDS}: a task of ` +
        "your workspace, whose repository it works in. Left out, it stands at the top.",
    ),
  ),
  subTaskIds: Schema.optionalKey(
    describeWire(
      TASK_IDS,
      `Its sub-tasks (the tasks it is the parent of), each by ${TASK_REF_WORDS}, ` +
        "each a task of your workspace with no parent yet, working in one repository " +
        "with it, which it takes, so leave repository out. Left out, it has none.",
    ),
  ),
  blockedBy: Schema.optionalKey(
    describeWire(
      TASK_IDS,
      `Its blocked-by (the tasks it waits on), each by ${TASK_REF_WORDS}, ` +
        "each a task of your workspace, such as a sibling whose work comes first. Left out, it " +
        "waits on none.",
    ),
  ),
  blocks: Schema.optionalKey(
    describeWire(
      TASK_IDS,
      `Its blocks (the tasks that wait on it), each by ${TASK_REF_WORDS}, each ` +
        "a task of your workspace. Left out, none waits on it.",
    ),
  ),
};

const CREATE_TASK_INPUT = Schema.Struct({
  ...CREATE_TASK_FIELDS_BEFORE,
  description: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isMaxLength(TASK_BOUNDS.MAX_BODY_CHARS)),
      "The description's body to start it with, as Markdown under its sections' ## headings, without " +
        "the # title, which the task's name is; an agent started on it with no prompt is handed " +
        "it. Left out, it starts empty.",
    ),
  ),
  ...CREATE_TASK_FIELDS_AFTER,
  fromMessage: FROM_MESSAGE_INPUT,
});

const readCreateAsked = Schema.decodeUnknownResult(CREATE_TASK_INPUT);

const namesRetiredPlan = Schema.is(Schema.Struct({ plan: Schema.Unknown }));

const namesRetiredRelation = Schema.is(Schema.Struct({ relation: Schema.Unknown }));

const namesStatus = Schema.is(Schema.Struct({ status: Schema.Unknown }));

export const CREATE_TASK_TOOL = {
  name: AGENT_TOOL.CREATE_TASK,
  description:
    "Make a task in your workspace for the developer you work for, as the sidebar's New task " +
    "would: owned by them, on the repository named, " +
    "with their brief and a description to start from where given, and no agent on it, for work that " +
    "should stand as a task of its own where the developer asked for one, or, as a Manager, for " +
    "work you start; " +
    `start an agent on it with ${AGENT_TOOL.START_AGENT}'s taskId. ` +
    "Give it a status, a priority, and an assignee where the developer said them. A task a " +
    "Manager makes is under that Manager unless it names another manager, or null for none; a " +
    "sub-task naming none takes its parent's. Its parent, " +
    "sub-tasks, and blocks are all written in the same call: a child always works in its parent's " +
    "repository, and a child that waits on a sibling takes a parentTaskId and a blockedBy. " +
    REUSE_FIRST_WORDS,
  inputSchema: CREATE_TASK_INPUT,
} as const;

const TITLE_HEADING = /^(?:[ \t]*\r?\n)*[ ]{0,3}#(?:[ \t][^\r\n]*)?\r?(?:\n|$)/u;

function descriptionTextOf(description: string): string {
  return description.replace(TITLE_HEADING, "").trim();
}

function revisionWriterOf(call: AgentCall): NonNullable<TaskCreateAsked["writer"]> {
  const agent = callerAgent(call.caller);

  return agent === undefined
    ? { actor: DESCRIPTION_ACTOR.DEVELOPER }
    : { actor: DESCRIPTION_ACTOR.AGENT, agentId: agent.id };
}

function relationsOf(asked: {
  readonly subTaskIds?: readonly string[];
  readonly blockedBy?: readonly string[];
  readonly blocks?: readonly string[];
}): readonly TaskCreateRelation[] {
  const sideOf = (ids: readonly string[] | undefined, kind: TaskCreateRelation["kind"]) =>
    (ids ?? []).map((taskId) => ({ kind, taskId }));

  return [
    ...sideOf(asked.subTaskIds, TASK_CREATE_RELATION_KIND.PARENT_OF),
    ...sideOf(asked.blockedBy, TASK_CREATE_RELATION_KIND.BLOCKED_BY),
    ...sideOf(asked.blocks, TASK_CREATE_RELATION_KIND.BLOCKS),
  ];
}

interface CreatedTasks {
  readonly parentTaskId?: string;
  readonly subTaskIds?: readonly string[];
  readonly blockedBy?: readonly string[];
  readonly blocks?: readonly string[];
}

const CREATED_TASK_LISTS = ["subTaskIds", "blockedBy", "blocks"] as const;

const createdTasksById = (userId: string, workspaceId: string, asked: CreatedTasks) =>
  Effect.gen(function* () {
    const parent =
      asked.parentTaskId === undefined
        ? Result.succeed(undefined)
        : yield* taskIdOfInput(
            userId,
            workspaceId,
            { opening: "Not made", field: "parentTaskId" },
            asked.parentTaskId,
          );

    if (Result.isFailure(parent)) return Result.fail(parent.failure);
    const byId: { -readonly [K in keyof CreatedTasks]: CreatedTasks[K] } = {};

    if (parent.success !== undefined) byId.parentTaskId = parent.success;

    for (const field of CREATED_TASK_LISTS) {
      const written = asked[field];

      if (written === undefined) continue;

      const ids = yield* taskIdsOfInput(
        userId,
        workspaceId,
        { opening: "Not made", field },
        written,
      );

      if (Result.isFailure(ids)) return Result.fail(ids.failure);
      byId[field] = ids.success;
    }

    return Result.succeed(byId);
  });

function originOf(call: AgentCall): { readonly origin?: TaskOrigin } {
  const agent = callerAgent(call.caller);

  return agent === undefined
    ? {}
    : { origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: agent.id } };
}

function managerAskerOf(call: AgentCall, workspaceId: string, cause: WorkCause) {
  const agent = callerAgent(call.caller);

  if (agent?.kind !== AGENT_KIND.MANAGER) return Effect.succeed(undefined);
  const { privateManagerId } = agent;

  const fromCause = causeRequesterOf(cause);

  if (Option.isSome(fromCause)) {
    const requester = fromCause.value;

    if (requester === null) return Effect.succeed(undefined);

    const admitted =
      privateManagerId === null
        ? isWorkspaceMember(requester, workspaceId)
        : isManagerMember(requester, privateManagerId);

    return Effect.map(admitted, (member) => (member ? requester : undefined));
  }

  return turnMemberAsker({ userId: agent.userId, conversationId: agent.conversationId });
}

const madeRefusal =
  (parentNamed: boolean) =>
  (
    failure:
      | HostedRefusal
      | TaskAssigneeNotMember
      | TaskManagerRefused
      | TaskIdTaken
      | TaskCreateRelationRefused
      | StoreFailure,
  ): Effect.Effect<string, StoreFailure> => {
    if (!("_tag" in failure)) return Effect.succeed(repositoryRefusalWords(failure));

    return Match.value(failure).pipe(
      Match.tag("TaskAssigneeNotMember", () => Effect.succeed(CREATE_TASK_REFUSAL.NOT_MEMBER)),
      Match.tag("TaskManagerRefused", () => Effect.succeed(CREATE_TASK_REFUSAL.NOT_MANAGER)),
      Match.tag("TaskParentHeld", () => Effect.succeed(CREATE_TASK_REFUSAL.PARENT_HELD)),
      Match.tag("TaskParentRepositoryDiffers", () =>
        Effect.succeed(
          parentNamed
            ? CREATE_TASK_REFUSAL.PARENT_REPOSITORY
            : CREATE_TASK_REFUSAL.CHILD_REPOSITORY,
        ),
      ),
      Match.tag("TaskParentCycle", "TaskBlockCycle", () =>
        Effect.succeed(CREATE_TASK_REFUSAL.RELATION_CYCLE),
      ),
      Match.tag("TaskParentUnreached", () =>
        Effect.succeed(
          parentNamed ? CREATE_TASK_REFUSAL.NO_PARENT : CREATE_TASK_REFUSAL.NO_RELATED,
        ),
      ),
      Match.tag("TaskRelationUnreached", "TaskBlockSelf", "TaskBlockAcrossWorkspaces", () =>
        Effect.succeed(CREATE_TASK_REFUSAL.NO_RELATED),
      ),
      Match.tag("TaskIdTaken", () => Effect.succeed(CREATE_TASK_REFUSAL.ID_TAKEN)),
      Match.orElse((store): Effect.Effect<string, StoreFailure> => Effect.fail(store)),
    );
  };

const managerAskedOf = (
  call: AgentCall,
  named: string | null | undefined,
  parentNamed: boolean,
): Effect.Effect<
  Result.Result<string | null | undefined, string>,
  StoreFailure,
  DatabaseServices
> =>
  Effect.gen(function* () {
    const agent = callerAgent(call.caller);

    if (agent !== undefined && onPrivateSide(agent)) {
      const { privateManagerId } = agent;

      return privateManagerId === null || (named ?? privateManagerId) !== privateManagerId
        ? Result.fail(CREATE_TASK_REFUSAL.PRIVATE_MANAGER)
        : Result.succeed(privateManagerId);
    }

    if (Predicate.isString(named)) {
      const manager = yield* readAgent(callerUserId(call.caller), named);

      return Option.exists(manager, (found) => privateToAnother(answerReachOf(agent), found))
        ? Result.fail(CREATE_TASK_REFUSAL.NOT_MANAGER)
        : Result.succeed(named);
    }

    if (named !== undefined || parentNamed) return Result.succeed(named);

    return Result.succeed(agent?.kind === AGENT_KIND.MANAGER ? agent.id : undefined);
  });

function createdAnswer(
  made: Pick<
    TaskSummary,
    "id" | "name" | "repository" | "number" | "status" | "priority" | "assignee" | "manager"
  >,
  naming: Parameters<typeof taskStandingOf>[1],
) {
  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    task: {
      id: made.id,
      ...taskStandingOf(made, naming),
      name: made.name,
      repository: made.repository ?? null,
    },
  };
}

export function runCreateTask(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  if (namesRetiredPlan(input)) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.RENAMED_DESCRIPTION));
  }

  if (namesRetiredRelation(input)) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.RENAMED_RELATION));
  }

  if (!namesStatus(input)) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.NO_STATUS));
  }

  const asked = readCreateAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.UNREADABLE));
  }

  const { repository } = asked.success;

  const inTree =
    asked.success.parentTaskId !== undefined || (asked.success.subTaskIds ?? []).length > 0;

  if (repository === undefined && !inTree) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.NO_REPOSITORY));
  }

  const { name, brief, description, status, priority, assignee, manager } = asked.success;

  const assigneeId =
    assignee === undefined || assignee === null ? undefined : assigneeIdOf(assignee);

  if (assignee !== undefined && assignee !== null && assigneeId === undefined) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.NOT_MEMBER));
  }

  const managerNamed = manager === undefined || manager === null ? manager : managerIdOf(manager);

  if (manager !== undefined && manager !== null && managerNamed === undefined) {
    return Effect.succeed(agentToolRejected(CREATE_TASK_REFUSAL.NOT_MANAGER));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) {
        return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      }

      const userId = callerUserId(call.caller);
      const id = calledId(userId, call.clientKey);
      const naming = yield* workspaceNamingOf(userId, workspace.value);

      const before = yield* readTask(yield* memberDb(userId), id);

      if (Option.isSome(before) && before.value.task.workspaceId === workspace.value) {
        const managers = yield* answerableManagersOf(call.caller, [before.value.task]);

        return createdAnswer(before.value.task, { ...naming, managers });
      }

      const named = yield* createdTasksById(userId, workspace.value, asked.success);

      if (Result.isFailure(named)) return agentToolRejected(named.failure);
      const { parentTaskId } = named.success;
      const relations = relationsOf(named.success);

      const parentRefused =
        parentTaskId === undefined
          ? undefined
          : yield* taskWriteRefusal(
              answerReachOf(callerAgent(call.caller)),
              userId,
              parentTaskId,
              CREATE_TASK_REFUSAL.NO_PARENT,
            );

      if (parentRefused !== undefined) return agentToolRejected(parentRefused);

      const managerAsked = yield* managerAskedOf(call, managerNamed, parentTaskId !== undefined);

      if (Result.isFailure(managerAsked)) return agentToolRejected(managerAsked.failure);
      const managerAgentId = managerAsked.success;
      const cause = yield* causeOfCall(callerAgent(call.caller), asked.success.fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(cause.failure);

      const assigned =
        assignee === undefined
          ? yield* managerAskerOf(call, workspace.value, cause.success)
          : assigneeId;

      const fromMessage = fromMessageOfCause(cause.success);

      const made = yield* createTaskAsked(
        yield* memberDb(userId),
        {
          id,
          organizationId: workspace.value,
          name,
          ...(repository === undefined ? undefined : { repository }),
          ...(brief === undefined ? undefined : { brief }),
          status,
          ...(priority === undefined ? undefined : { priority }),
          assigneeId: assigned ?? null,
          ...(managerAgentId === undefined ? undefined : { managerAgentId }),
          ...(parentTaskId === undefined ? undefined : { parentTaskId }),
          ...(fromMessage === undefined ? undefined : { fromMessage }),
          ...originOf(call),
          text: descriptionTextOf(description ?? ""),
          writer: revisionWriterOf(call),
          relations,
          cause: cause.success,
        },
        SERVER_TASK_SOURCE.AGENT,
      ).pipe(
        Effect.map((created) => created.task.task),
        Effect.catch(madeRefusal(parentTaskId !== undefined)),
      );

      if (Predicate.isString(made)) return agentToolRejected(made);

      const managers = yield* answerableManagersOf(call.caller, [made]);

      return createdAnswer(made, { ...naming, managers });
    }),
    CREATE_TASK_REFUSAL.STORE,
  );
}
