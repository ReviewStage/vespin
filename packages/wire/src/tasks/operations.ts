import { Schema as EffectSchema } from "effect";
import { MAXIMUM_START_BODY_BYTES } from "../agents/agent-start.js";
import { STOP_REFUSALS } from "../agents/stop-refusals.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  descriptionEditAnswerSchema,
  descriptionEditRequestSchema,
} from "./description-edit-wire.js";
import { TASK_PATH, TASKS_PATH, WORKSPACES_PATH } from "./paths.js";
import { MAX_TASK_NUMBER } from "./task-number.js";
import {
  descriptionRevisionAnswerSchema,
  descriptionRevisionSeqSchema,
  descriptionRevisionsAnswerSchema,
  heldTaskListAnswerSchema,
  TASK_BOUNDS,
  TASK_LIST_QUERY,
  taskAnswerSchema,
  taskBlockRequestSchema,
  taskCreateRequestSchema,
  taskDeleteAnswerSchema,
  taskFoundAnswerSchema,
  taskNumberSchema,
  taskParentRequestSchema,
  taskRelationChangeRequestSchema,
  taskRestoreAnswerSchema,
  taskStartAnswerSchema,
  taskUpdateRequestSchema,
} from "./task-wire.js";

const NAME_BODY_BYTES = 8_192;

const BRIEF_BYTES = TASK_BOUNDS.MAX_BRIEF_CHARS * 6;

const START_BODY_BYTES = NAME_BODY_BYTES + BRIEF_BYTES + MAXIMUM_START_BODY_BYTES;

const EDIT_BODY_BYTES = TASK_BOUNDS.MAX_BODY_CHARS * 2 * 6 + 1_024;

const DESCRIPTION_PATH = `${TASK_PATH}/description` as const;
const REVISIONS_PATH = `${DESCRIPTION_PATH}/revisions` as const;
const REVISION_PATH = `${REVISIONS_PATH}/{seq}` as const;

const taskParams = { id: EffectSchema.String };

const taskParamsSchema = EffectSchema.Struct(taskParams);

const revisionSeqText = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(descriptionRevisionSeqSchema),
);

const taskNumberText = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(taskNumberSchema.check(EffectSchema.isLessThanOrEqualTo(MAX_TASK_NUMBER))),
);

export const TASK_START_STATUS = {
  RETRIED: 200,
  CREATED: 201,
} as const;

const startedSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(TASK_START_STATUS)),
  body: taskStartAnswerSchema,
});

const SINCE = 36;

export const taskOperations = [
  query({
    name: "tasks.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TASKS_PATH,
    input: EffectSchema.Struct({
      [TASK_LIST_QUERY.ARCHIVED]: EffectSchema.optionalKey(EffectSchema.String),
    }),
    output: heldTaskListAnswerSchema,
    expose: {
      agentTool: {
        name: "list_tasks",
        description:
          "List the tasks of your workspace, started by any member, the Done and Canceled ones among them: each with its id, its key (such as ACME-42), its name, status, priority, assignee's mention link, the mention link of the Manager it is under (null for none), repository, who started it, whether it is the task you work on, its followers (each with their name and id, and whether its agents may use their machines), and the sectionId of the sidebar section the developer you work for keeps it in, the newest first and at most 50 a page, with nextOffset where more stand and total, how many match in all; and beside them every section that developer keeps in this workspace's sidebar, by its id and title.",
      },
      cli: {
        command: ["task", "list"],
        description: "List the workspace's tasks, newest first",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "tasks.create",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: TASKS_PATH,
    input: exactInput(taskCreateRequestSchema),
    output: startedSchema,
    successStatus: TASK_START_STATUS.CREATED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: START_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.ALREADY_WRITTEN,
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.TASK_PARENT_CYCLE,
      HOSTED_API_ERROR.TASK_PARENT_HELD,
      HOSTED_API_ERROR.TASK_BLOCK_CYCLE,
      HOSTED_API_ERROR.ID_TAKEN,
    ],
    expose: {
      agentTool: {
        name: "create_task",
        description:
          "Make a task in your workspace for the developer you work for, as the sidebar's New task would: owned by them, on the repository named, with their brief and a description to start from where given, and no agent on it, for work that should stand as a task of its own where the developer asked for one, or, as a Manager, for work you start; start an agent on it with start_agent's taskId. Give it a status, a priority, and an assignee where the developer said them. A task a Manager makes is under that Manager unless it names another manager, or null for none; a sub-task naming none takes its parent's. Its parent, sub-tasks, and blocks are all written in the same call: a child always works in its parent's repository, and a child that waits on a sibling takes a parentTaskId and a blockedBy. Look first with list_agents and list_tasks by a word of the project's name, and reuse a Manager or task that fits rather than making another.",
      },
      cli: {
        command: ["task", "create"],
        description:
          "Create a task in this folder's repository, and with --start or --prompt start an agent on it",
        flagByInput: {
          name: { name: "title", description: "The task's name" },
          repository: {
            name: "repo",
            description: "The GitHub repository, owner/name (default: this folder's origin)",
          },
        },
      },
    },
  }),
  query({
    name: "tasks.find",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${WORKSPACES_PATH}/{workspace}/tasks/{number}`,
    input: EffectSchema.Struct({ workspace: EffectSchema.String, number: taskNumberText }),
    output: taskFoundAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "tasks.open",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TASK_PATH,
    input: taskParamsSchema,
    output: taskAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "read_task",
        description:
          "Read one task of your workspace by its id or its key, a teammate's included: its key, name, status, priority, assignee, the Manager it is under (null for none), repository, who started it (startedBy, and startedByUserId to link them by), whether it is the task you work on, the brief the developer started it with, the tasks it is blocked by and the tasks it blocks, its followers, and its description as last saved, at most 40000 characters a read, cut after a line where one ends within them. Where the description's nextOffset is not null, more is left: call again with offset: nextOffset for the rest. Read one before you start an agent on it, or to learn what another task is about.",
      },
      cli: {
        command: ["task", "view"],
        description: "Show a task: where it stands, its agents, pull requests, and open asks",
        flagByInput: {
          id: CLI_INPUT.TASK,
        },
      },
    },
  }),
  mutation({
    name: "tasks.update",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: TASK_PATH,
    input: exactBodyInput(taskParamsSchema, taskUpdateRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.ALREADY_WRITTEN,
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.AGENT_NOT_READY,
    ],
    expose: {
      agentTool: {
        name: "update_task",
        description:
          "Change a task of your workspace by its id, as the developer's own task menu would, on behalf of the developer you work for; name at least one change, and several go in one call. Mark a task Done, with status done, when the developer asks, or once its work is done and you are confident they won't follow up; never just because you answered a question or ended a turn. Done withdraws every ask still open on its threads, so mark it done only once you no longer need them, and archives every agent on the task, as archive_agent would but stopping none: an idle one at once, and one at work, you included, as its turn ends; Canceled does the same. A change of its status off Done brings those agents back, their asks left withdrawn, while a turn that reopens the task does not. Never change a teammate's task still in use unless the developer asked for it. A task is never archived: a settled one stands Done or Canceled. A block is advice, never a lock. A child task works in its parent's repository, so a parent working in another is refused, as is one under which the task would descend from itself. A task's Manager stands apart from its assignee: name another Manager to hand the task to it, or null to take it from under its Manager. Answers the task as it now stands, `already` true where every change named already stood. Then say which tasks you changed and how.",
      },
      cli: {
        command: ["task", "update"],
        description:
          "Change a task's status, priority, assignee, name, parent, blocks, or sidebar section",
        flagByInput: {
          "params.id": CLI_INPUT.TASK,
          "body.status": { name: "status", description: "Where it stands; done marks it done" },
          "body.priority": { name: "priority", description: "How much it matters" },
          "body.assigneeId": { name: "assignee", description: "A member, by account id" },
          "body.name": { name: "name", description: "Its new name" },
        },
      },
    },
  }),
  mutation({
    name: "tasks.block",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/blocks`,
    input: exactBodyInput(taskParamsSchema, taskBlockRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.TASK_BLOCK_CYCLE],
  }),
  mutation({
    name: "tasks.parent",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/parent`,
    input: exactBodyInput(taskParamsSchema, taskParentRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.TASK_PARENT_CYCLE,
    ],
  }),
  mutation({
    name: "tasks.relation",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/relation`,
    input: exactBodyInput(taskParamsSchema, taskRelationChangeRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.TASK_PARENT_CYCLE,
      HOSTED_API_ERROR.TASK_BLOCK_CYCLE,
    ],
    expose: {
      cli: {
        command: ["task", "relate"],
        description:
          "Move a relation between two tasks to another kind in one step, or add it where none stood",
        flagByInput: {
          "params.id": CLI_INPUT.TASK,
          "body.taskId": {
            name: "other",
            description: "The other task, by its id, its number, or its key",
          },
          "body.from": { name: "from", description: "How the other task stands to it now" },
          "body.to": { name: "to", description: "How the other task stands to it from now on" },
        },
      },
    },
  }),
  mutation({
    name: "tasks.delete",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: TASK_PATH,
    input: taskParamsSchema,
    output: taskDeleteAnswerSchema,
    refuses: STOP_REFUSALS,
    expose: {
      cli: {
        command: ["task", "delete"],
        description:
          "Delete a task for good: its agents are stopped first, then it goes with its description and transcripts",
        flagByInput: {
          id: CLI_INPUT.TASK,
        },
      },
    },
  }),
  mutation({
    name: "tasks.editDescription",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: DESCRIPTION_PATH,
    input: exactBodyInput(taskParamsSchema, descriptionEditRequestSchema),
    output: descriptionEditAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: EDIT_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "edit_description",
        description:
          "Take notes on the description of a task of your workspace, your own or another, which read_task reads first, as its notetaker does: add a point under a heading, or replace text copied exactly from it, headings and whole sections included, with what it becomes, or with nothing to delete it; a note may open headings of its own, to rename, split, merge, move, or drop sections. Write a file, a pull request, or an issue a note names as a mention, such as [@store.ts](https://github.com/<owner>/<name>/blob/HEAD/<path>). Add a picture, such as a screenshot of what you built, or a PDF you wrote, by its file in your sandbox under pictures. Every save is recorded in the description as yours, and you do not wait for an answer. A call's notes and pictures land together or not at all: where one names text or a heading the description does not hold exactly once, nothing is saved and the call answers the description as it stands, to retry from. A turn may take at most 40 notes across all its calls, each picture one: batch your edits into fewer, larger replacements, such as one replace of a whole section rather than one per line.",
      },
      cli: {
        command: ["description", "edit"],
        description: "Replace a task's description with Markdown from a file or stdin",
        flagByInput: {
          "params.id": CLI_INPUT.TASK,
        },
      },
    },
  }),
  query({
    name: "tasks.descriptionRevisions",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REVISIONS_PATH,
    input: EffectSchema.Struct({
      ...taskParams,
      before: EffectSchema.optionalKey(revisionSeqText),
    }),
    output: descriptionRevisionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["description", "history"],
        description: "List a task's description history, the newest revisions first",
        flagByInput: {
          id: CLI_INPUT.TASK,
          before: {
            name: "before",
            description: "Read the older revisions before this one: the earlier a page printed",
          },
        },
      },
    },
  }),
  query({
    name: "tasks.descriptionRevision",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REVISION_PATH,
    input: EffectSchema.Struct({ ...taskParams, seq: revisionSeqText }),
    output: descriptionRevisionAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["description", "show"],
        description: "Print a task's description as Markdown, now or at one revision",
        flagByInput: {
          id: CLI_INPUT.TASK,
          seq: {
            name: "revision",
            description:
              "The revision's number, as vespin description history lists it, to print the description as it stood after it",
          },
        },
      },
    },
  }),
  mutation({
    name: "tasks.restoreDescription",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${REVISION_PATH}/restore`,
    input: EffectSchema.Struct({ ...taskParams, seq: revisionSeqText }),
    output: taskRestoreAnswerSchema,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["description", "restore"],
        description:
          "Put one revision back as a task's description, kept as a new revision you can undo",
        flagByInput: {
          id: CLI_INPUT.TASK,
          seq: {
            name: "revision",
            description: "The revision's number, as vespin description history lists it",
          },
        },
      },
    },
  }),
] as const;
