import { memberDb } from "@repo/database/core/scoped-db";
import { cliTaskRefOf } from "@repo/features/cli-task-ref";
import { descriptionNotesSchema } from "@repo/features/description-notes";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { TASK_STATUS } from "@repo/features/task-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Schema } from "effect";
import {
  agentToolRejected,
  callerUserId,
  LIST_TASKS_TOOL,
  NO_PARENT_TASK,
  runListTasks,
  runUpdateTask,
  TASKS_LIST_LIMIT,
  UPDATE_TASK_REFUSAL,
  UPDATE_TASK_TOOL,
} from "../agents/agent-tools.js";
import {
  DESCRIPTION_EDIT_REFUSAL,
  recordMemberDescriptionNotes,
} from "../agents/coder-host/description-edit.js";
import {
  CHANGE_TASK_RELATION_INPUT,
  runChangeTaskRelation,
} from "../agents/task-relation-tools.js";
import {
  CREATE_TASK_TOOL,
  DESCRIPTION_TEXT_READ_CHARS,
  READ_TASK_REFUSAL,
  READ_TASK_TOOL,
  runCreateTask,
  runReadTask,
} from "../agents/task-tools.js";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR, wireUuidSchema } from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import { listWorkspaces } from "../live/reads/workspaces.js";
import { deleteTaskOfStoppedAgents } from "../tasks/task-delete.js";
import { readAcrossWorkspaces } from "./across-workspaces.js";
import { AdmittedMember } from "./admission.js";
import {
  ACROSS_WORKSPACES_INPUT,
  ACROSS_WORKSPACES_REFUSAL,
  ADDITIVE,
  acrossWorkspacesWords,
  DESTRUCTIVE,
  IDEMPOTENT_CHANGE,
  LIST_TASK_WORDS,
  listAsMember,
  listWriteAsMember,
  memberCaller,
  memberMcpTool,
  memberTaskInput,
  onMemberTask,
  READ_ONLY,
  TASK_WORKSPACE_INPUT,
  WORKSPACE_INPUT,
  writeOnMemberTask,
} from "./tool.js";

const ListTasksInputSchema = Schema.Struct({
  workspace: ACROSS_WORKSPACES_INPUT,
  ...LIST_TASKS_TOOL.inputSchema.fields,
});

export const MEMBER_LIST_TASKS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_TASKS,
  description:
    "List the tasks (issues, tickets) of a workspace the member belongs to, started by any member, the Done and " +
    "Canceled ones among them: each with its id, its key (such as ACME-42), its name, where it " +
    `stands (its status: ${Object.values(TASK_STATUS).join(", ")}) and how much it matters (its ` +
    "priority), who it is assigned to (its assignee's mention link, null for no one), the " +
    "Manager it is under (its agent mention link, null for none), the " +
    "repository its agents work in (null for none yet), who started it, how many of its " +
    "agents' pull requests are open, drafts among them (openPrCount), and how many of its agents " +
    "are at work now (activeAgentCount), the newest first and at most " +
    `${TASKS_LIST_LIMIT} a page, with nextOffset where more stand and total, how many match ` +
    "in all. include adds what is left out by default: followers, each task's followers (each " +
    "with their name and id, whether they are its assignee, and whether its agents may use " +
    "their machines); sections, every section the member keeps in that workspace's sidebar, " +
    "each with its id and title, and the sectionId of the one each task is in (null for none). Narrow " +
    "it by words of a task's name or repository with nameContains, by its repository, by the " +
    "Manager it is under with manager, by where it stands with status, by " +
    "who it is assigned to with assignee, and by the task it is a sub-task of with " +
    `parentTaskId. ${acrossWorkspacesWords("tasks")} A task named in parentTaskId alone names ` +
    "its workspace. Call it to find a " +
    `task to read with ${MEMBER_MCP_TOOL.READ_TASK}, or to narrow ` +
    `${MEMBER_MCP_TOOL.LIST_AGENTS} to one.`,
  input: ListTasksInputSchema,
  annotations: READ_ONLY,
  run: ({ workspace, ...asked }) => {
    if (workspace !== undefined) {
      return listAsMember(workspace, (call) => runListTasks(call, asked));
    }

    if (asked.parentTaskId !== undefined && asked.parentTaskId !== NO_PARENT_TASK) {
      return onMemberTask({ taskId: asked.parentTaskId }, LIST_TASK_WORDS, (call, held) =>
        runListTasks(call, { ...asked, parentTaskId: held }),
      );
    }

    if (asked.offset !== undefined) {
      return Effect.succeed(agentToolRejected(ACROSS_WORKSPACES_REFUSAL.OFFSET));
    }

    return Effect.gen(function* () {
      const member = yield* AdmittedMember;
      const workspaces = yield* listWorkspaces(member.userId);

      return yield* readAcrossWorkspaces(workspaces, "tasks", (workspaceId) =>
        runListTasks(memberCaller(member, workspaceId), asked),
      );
    });
  },
});

const MemberReadTaskInputSchema = Schema.Struct({
  workspace: TASK_WORKSPACE_INPUT,
  ...READ_TASK_TOOL.inputSchema.fields,
});

const MEMBER_READ_TASK_NAMING =
  "Read one task (issue, ticket) the member can open, a teammate's included, by its id or its key (such as " +
  "ACME-42) in whichever of the member's workspaces it stands: its " +
  "id, key, name, where it stands (its status) and how much it matters (its priority), " +
  "who it is assigned to, the Manager it is under (null for none), " +
  "repository, who started it (startedBy, and startedByUserId to link them by), the brief it " +
  "was started with (null for none), the tasks it is blocked by and the tasks it blocks (each " +
  "with its id, name, and status), ";

export const MEMBER_READ_TASK_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.READ_TASK,
  description:
    MEMBER_READ_TASK_NAMING +
    "its followers (each with their name and id, " +
    "whether they are its assignee, and whether its agents may use their machines; " +
    "absent where the workspace keeps none), its description as last saved, at most " +
    `${DESCRIPTION_TEXT_READ_CHARS} characters a read, cut after a line where one ends within ` +
    "them (where its nextOffset is not null, call again with offset: nextOffset for the rest), " +
    "and its pages " +
    "(each with its id, title, newestVersion, and shownBy, the agent that showed it by its agentId " +
    `and name, null for none), which ${MEMBER_MCP_TOOL.READ_PAGE} reads. ` +
    `${MEMBER_MCP_TOOL.LIST_AGENTS} with its taskId names the agents on it.`,
  input: MemberReadTaskInputSchema,
  annotations: READ_ONLY,
  run: ({ workspace, ...asked }) =>
    Effect.gen(function* () {
      const { taskId } = asked;
      const ref = cliTaskRefOf(taskId);

      if (ref === undefined) return agentToolRejected(READ_TASK_REFUSAL.UNREADABLE);

      if (workspace !== undefined) {
        return yield* listAsMember(workspace, (call) => runReadTask(call, asked));
      }

      return yield* onMemberTask(
        { taskId },
        { opening: "Not read", noTask: READ_TASK_REFUSAL.NO_TASK },
        (call, held) => runReadTask(call, { ...asked, taskId: held }),
      );
    }),
});

const CreateTaskInputSchema = Schema.Struct({
  workspace: WORKSPACE_INPUT,
  name: CREATE_TASK_TOOL.inputSchema.fields.name,
  brief: CREATE_TASK_TOOL.inputSchema.fields.brief,
  description: CREATE_TASK_TOOL.inputSchema.fields.description,
  status: CREATE_TASK_TOOL.inputSchema.fields.status,
  priority: CREATE_TASK_TOOL.inputSchema.fields.priority,
  assignee: CREATE_TASK_TOOL.inputSchema.fields.assignee,
  manager: CREATE_TASK_TOOL.inputSchema.fields.manager,
  parentTaskId: CREATE_TASK_TOOL.inputSchema.fields.parentTaskId,
  subTaskIds: CREATE_TASK_TOOL.inputSchema.fields.subTaskIds,
  blockedBy: CREATE_TASK_TOOL.inputSchema.fields.blockedBy,
  blocks: CREATE_TASK_TOOL.inputSchema.fields.blocks,
});

const MEMBER_CREATE_TASK_WORDS =
  "Make a task (issue, ticket) in a workspace the member belongs to, as the member's own sidebar New task " +
  "would: owned by them, with their brief and a description to start from where given, and no agent on it; the desktop shows it as one they made. Give " +
  "it a status, a priority, and an assignee where the member said them, and a manager to put " +
  "it under one of the workspace's Managers. Give it a " +
  "parentTaskId to make it a child task of another, to any depth. " +
  "Give it subTaskIds to make it " +
  "the parent of tasks that have none, and blockedBy and blocks for the tasks it waits on and " +
  `the tasks that wait on it, as ${MEMBER_MCP_TOOL.UPDATE_TASK} names them, all written in the ` +
  "same call: a child that waits on a sibling takes a parentTaskId and a blockedBy. " +
  `Then start an agent on it ` +
  `with ${MEMBER_MCP_TOOL.START_AGENT}'s taskId.`;

export const MEMBER_CREATE_TASK_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.CREATE_TASK,
  description: MEMBER_CREATE_TASK_WORDS,
  input: CreateTaskInputSchema,
  annotations: ADDITIVE,
  run: ({ workspace, ...asked }) =>
    listWriteAsMember(workspace, (call) => runCreateTask(call, asked)),
});

const MEMBER_UPDATE_PINNED = Schema.optionalKey(
  describeWire(
    Schema.Boolean,
    "true to pin it in the member's sidebar, false to unpin it; their pin alone, no other " +
      "member's.",
  ),
);

const MEMBER_UPDATE_SECTION = Schema.optionalKey(
  describeWire(
    Schema.NullOr(wireUuidSchema),
    "The sidebar section the member keeps it in, by the id " +
      `${MEMBER_MCP_TOOL.LIST_TASKS} with include sections or ${MEMBER_MCP_TOOL.CREATE_SECTION} answered; it leaves ` +
      "the section it stood in and lands at the top of this one. null takes it out of its " +
      "section, back under Tasks.",
  ),
);

const UpdateTaskInputSchema = Schema.Struct({
  workspace: TASK_WORKSPACE_INPUT,
  ...UPDATE_TASK_TOOL.inputSchema.fields,
  pinned: MEMBER_UPDATE_PINNED,
  sectionId: MEMBER_UPDATE_SECTION,
});

const UPDATE_TASK_WORDS = { opening: "Not run", noTask: UPDATE_TASK_REFUSAL.NO_TASK } as const;

const MEMBER_UPDATE_TASK_WORDS =
  "Change a task the member can open, by its id or its key, a " +
  "teammate's included, as the member's own " +
  "task menu would: rename it, set where it stands (its status) " +
  "or how much it matters (its priority), assign it to a member of its workspace or to no " +
  "one, put it under one of the workspace's Managers or none (manager), pin or unpin it in the member's sidebar, move it into one of their sidebar sections " +
  "or back out of it (sectionId), put it under a parent task or take it out from under one, " +
  "or add and take away the tasks it is blocked by and the tasks it blocks; name at least " +
  "one change, and several go in one call. Mark a task whose work is done Done, with status " +
  "done, as the menu's Mark done does; that withdraws every ask still open on its threads, and " +
  `archives every agent on the task, as ${MEMBER_MCP_TOOL.UPDATE_AGENT}'s archived would but stopping ` +
  "none: an idle one at once, and one at work as its turn ends; Canceled does the same. A change of its status off Done brings those " +
  "agents back, their asks left withdrawn. " +
  "A block is Linear's: the blocker's work comes first and the task it blocks waits on it. " +
  "Both tasks must be in one workspace, a task never blocks itself, and a block that would " +
  "close a cycle is refused. A parent under which the task would descend from itself " +
  "is refused.";

export const MEMBER_UPDATE_TASK_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.UPDATE_TASK,
  description: MEMBER_UPDATE_TASK_WORDS,
  input: UpdateTaskInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ workspace, ...asked }) =>
    writeOnMemberTask({ workspace, taskId: asked.taskId }, UPDATE_TASK_WORDS, (call, taskId) =>
      runUpdateTask(call, { ...asked, taskId }),
    ),
});

export const MEMBER_CHANGE_TASK_RELATION_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.CHANGE_TASK_RELATION,
  description:
    "Move one relation between a task the member can open and another task of its workspace " +
    "from the kind it stands in to another, in one step, as the task head's menu changes a " +
    "relation's kind in place: from how the other task stands to the task now (blocked-by, " +
    "blocks, sub-task, or parent) to how it stands once moved, such as a blocker made a " +
    "sub-task, or a block turned around. The old relation is taken away and the new one added " +
    "together, so either both land or neither does; one that did not stand in the kind it " +
    "leaves is left alone, and the new one is added still. A block that would close a cycle " +
    "is refused, as is a parent under which a task would descend from itself.",
  input: Schema.Struct({ workspace: TASK_WORKSPACE_INPUT, ...CHANGE_TASK_RELATION_INPUT.fields }),
  annotations: IDEMPOTENT_CHANGE,
  run: ({ workspace, ...asked }) =>
    writeOnMemberTask({ workspace, taskId: asked.taskId }, UPDATE_TASK_WORDS, (call, taskId) =>
      runChangeTaskRelation(call, { ...asked, taskId }),
    ),
});

const DELETE_TASK_REFUSAL = {
  NO_TASK: `Not deleted: the member can open no task with that id; ${MEMBER_MCP_TOOL.LIST_TASKS} names them.`,
  AT_WORK:
    "Not deleted: an agent of that task is starting or running, and a delete stops none. " +
    `Stop each with ${MEMBER_MCP_TOOL.STOP_AGENT} (${MEMBER_MCP_TOOL.LIST_AGENTS} with the ` +
    "taskId names each agent's status), then delete the task again.",
  UNAVAILABLE:
    "Not deleted: the service could not delete that task just now. The call may be made again.",
} as const;

function deleteTaskRefusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return DELETE_TASK_REFUSAL.NO_TASK;
    case HOSTED_API_ERROR.AGENT_NOT_READY:
      return DELETE_TASK_REFUSAL.AT_WORK;
    default:
      return DELETE_TASK_REFUSAL.UNAVAILABLE;
  }
}

const DeleteTaskInputSchema = Schema.Struct({
  workspace: TASK_WORKSPACE_INPUT,
  taskId: memberTaskInput("The task to delete"),
});

export const MEMBER_DELETE_TASK_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.DELETE_TASK,
  description:
    "Delete a task the member can open for good, by its id or its key, a teammate's included, " +
    "in whichever of the member's workspaces it stands, " +
    "as the app's Permanently delete would: " +
    "the task goes with everything on it, its agents and their transcripts among it, and none " +
    "of it can be brought back, while its sub-tasks stay and stand at the top. It stops no agent: while any agent on the task is starting or " +
    `running it is refused, and ${MEMBER_MCP_TOOL.STOP_AGENT} stops each first. A delete ` +
    "refused leaves the task and its agents as they stood. " +
    "Delete one only when the member asks for it, and mark one done or canceled with " +
    `${MEMBER_MCP_TOOL.UPDATE_TASK}'s status where they only want it out of the way.`,
  input: DeleteTaskInputSchema,
  annotations: DESTRUCTIVE,
  run: (named) =>
    writeOnMemberTask(
      named,
      { opening: "Not deleted", noTask: DELETE_TASK_REFUSAL.NO_TASK },
      (call, taskId) =>
        Effect.flatMap(memberDb(callerUserId(call.caller)), (db) =>
          deleteTaskOfStoppedAgents(db, taskId),
        ).pipe(
          Effect.map(() => ({ status: ACTION_RESULT_STATUS.ACCEPTED, taskId })),
          Effect.catch((refusal) =>
            Effect.succeed(agentToolRejected(deleteTaskRefusalWords(refusal))),
          ),
        ),
    ),
});

const EditDescriptionInputSchema = Schema.Struct({
  workspace: TASK_WORKSPACE_INPUT,
  taskId: memberTaskInput("The task whose description to edit"),
  notes: describeWire(
    descriptionNotesSchema.fields.notes,
    "The notes to take, in order: `add` with the `section` heading to add under and its `text`, " +
      "or `replace` with the `find` text copied exactly from the description and the `text` it " +
      "becomes, empty to delete it.",
  ),
});

export const MEMBER_EDIT_DESCRIPTION_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.EDIT_DESCRIPTION,
  description:
    "Take notes on the description of a task the member can open, by its taskId, its id or its " +
    "key, as the member's own " +
    `edit, which ${MEMBER_MCP_TOOL.READ_TASK} reads first: add a point under one of its ` +
    "headings, or replace text copied exactly from the saved description, as much as names one place, " +
    "headings and whole sections included, with what it becomes, or with nothing to delete " +
    "it. A note's text may open headings of its own, so you can rename, split, merge, move, and " +
    "drop sections. Write a file, a pull request, or an issue a note names as a mention, a " +
    "Markdown link to its page whose words start with @, such as " +
    "[@store.ts](https://github.com/<owner>/<name>/blob/HEAD/<path>), so the description draws it as " +
    "a chip. Every save is kept in the description's history as the member's own. A call's notes land " +
    "together or not at all: where one names text or a heading the description does not hold exactly " +
    "once, nothing is saved and the call answers the description as it stands, to retry from.",
  input: EditDescriptionInputSchema,
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: ({ workspace, ...asked }) =>
    onMemberTask(
      { workspace, taskId: asked.taskId },
      { opening: "Not saved", noTask: DESCRIPTION_EDIT_REFUSAL.NO_TASK },
      ({ caller }, taskId) =>
        recordMemberDescriptionNotes(
          { userId: callerUserId(caller), taskId },
          { ...asked, taskId },
        ),
    ),
});
