import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { inboxRemindRequestSchema } from "../inbox/inbox-wire.js";
import { HTTP_METHOD } from "../json.js";
import { MESSAGE_REFUSALS } from "../messages/refusals.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
import {
  agentChangesAnswerSchema,
  agentReviewOptionsAnswerSchema,
} from "../pull-requests/pull-request-wire.js";
import { TASKS_PATH } from "../tasks/paths.js";
import { taskStatusSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  agentPermissionModeRequestSchema,
  approvalAnswerAnswerSchema,
  approvalAnswerRequestSchema,
} from "./agent-approval.js";
import { AGENT_BOUNDS } from "./agent-bounds.js";
import { agentStartRequestSchema, MAXIMUM_START_BODY_BYTES } from "./agent-start.js";
import { AGENT_STATUS } from "./agent-status.js";
import {
  AGENT_LIST_KIND,
  AGENT_LIST_QUERY,
  AGENT_WORKSPACE_QUERY,
  agentAnswerSchema,
  agentArchiveRequestSchema,
  agentChatHoldSchema,
  agentDeleteAnswerSchema,
  agentFaceRequestSchema,
  agentListAnswerSchema,
  agentPageAnswerSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentRenameRequestSchema,
  agentRewindRequestSchema,
  agentServersRequestSchema,
  agentThreadDoneAnswerSchema,
  agentThreadDoneRequestSchema,
  agentThreadRemindAnswerSchema,
  agentTurnChangesAnswerSchema,
  agentWarmAnswerSchema,
  agentWorkspaceListAnswerSchema,
  managerChangeRequestSchema,
} from "./agents-wire.js";
import { MANAGER_CREATE_BODY_BYTES, managerCreateRequestSchema } from "./manager-wire.js";
import { modelChoiceSchema } from "./model-choice.js";
import { AGENTS_PATH, MANAGERS_PATH } from "./paths.js";
import { replyButtonSentSchema, replyButtonViewSchema } from "./reply-button-wire.js";
import { STOP_REFUSALS } from "./stop-refusals.js";
import {
  runActionOutputAnswerSchema,
  sandboxResumedAnswerSchema,
  terminalCreatedAnswerSchema,
  terminalCreateRequestSchema,
  terminalRenameRequestSchema,
  terminalsAnswerSchema,
} from "./terminal-wire.js";
import { defaultMachineRequestSchema, workspaceToolsAnswerSchema } from "./workspace-tools-wire.js";

const CHOICE_BODY_BYTES = 4_096 + 6 * AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS;

const REMIND_BODY_BYTES = 1_024;

const TERMINAL_BODY_BYTES = 1_024;

const SANDBOX_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

const SHELL_REFUSALS = [
  ...SANDBOX_REFUSALS,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.SANDBOX_STOPPED,
] as const;

const AGENT_STOP_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
] as const;

const CHANGE_REFUSALS = [
  ...STOP_REFUSALS,
  HOSTED_API_ERROR.ALREADY_WRITTEN,
  HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
] as const;

const APPROVAL_ANSWER_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.APPROVAL_SETTLED,
  HOSTED_API_ERROR.UNAVAILABLE,
] as const;

const START_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.NO_REPOSITORY,
  HOSTED_API_ERROR.BRANCH_NOT_FOUND,
  HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
  HOSTED_API_ERROR.GITHUB_UNANSWERED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.BILLING_REQUIRED,
  HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
  HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE,
  HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT,
  HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE,
  HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED,
  HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
  HOSTED_API_ERROR.ID_TAKEN,
  HOSTED_API_ERROR.UPLOAD_NOT_KEPT,
] as const;

const AGENT_PATH = `${AGENTS_PATH}/{id}` as const;

const TERMINALS_PATH = `${AGENT_PATH}/terminals` as const;

export const AGENT_START_STATUS = { CREATED: 201, STARTED_BEFORE: 200 } as const;

const buttonParams = EffectSchema.Struct({
  id: EffectSchema.String,
  button: EffectSchema.String,
});

const PRESS_REFUSALS = [...new Set([...START_REFUSALS, ...MESSAGE_REFUSALS])];

const idParams = EffectSchema.Struct({ id: EffectSchema.String });

const threadParams = EffectSchema.Struct({
  id: EffectSchema.String,
  thread: EffectSchema.String,
});

const approvalParams = EffectSchema.Struct({
  id: EffectSchema.String,
  approval: EffectSchema.String,
});

const APPROVAL_BODY_BYTES = 32_768;

const terminalParams = EffectSchema.Struct({
  id: EffectSchema.String,
  terminal: EffectSchema.String,
});

const runActionParams = EffectSchema.Struct({
  id: EffectSchema.String,
  action: EffectSchema.String,
});

const RUN_ACTION_PATH = `${AGENT_PATH}/run-actions/{action}` as const;

const offsetQuery = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0))),
);

const archivedQuery = EffectSchema.optionalKey(EffectSchema.String);

const pullRequestNumberQuery = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(
    EffectSchema.Int.check(
      EffectSchema.isBetween({ minimum: 1, maximum: AGENT_BOUNDS.MAX_PULL_REQUEST_NUMBER }),
    ),
  ),
);

const agentChangeRequestSchema = EffectSchema.Union([
  agentRenameRequestSchema,
  agentArchiveRequestSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentServersRequestSchema,
  agentPermissionModeRequestSchema,
  agentFaceRequestSchema,
  managerChangeRequestSchema,
  modelChoiceSchema,
]);

const startAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(AGENT_START_STATUS)),
  body: agentAnswerSchema,
});

const SINCE = 36;

export const agentOperations = [
  query({
    name: "agents.listOfWorkspace",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AGENTS_PATH,
    input: EffectSchema.Struct({
      [AGENT_WORKSPACE_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(EffectSchema.String),
      [AGENT_WORKSPACE_QUERY.REPOSITORY]: EffectSchema.optionalKey(EffectSchema.String),
      [AGENT_WORKSPACE_QUERY.WORDS]: EffectSchema.optionalKey(EffectSchema.String),
      [AGENT_WORKSPACE_QUERY.ARCHIVED]: archivedQuery,
      [AGENT_WORKSPACE_QUERY.KIND]: EffectSchema.optionalKey(
        EffectSchema.Literals(Object.values(AGENT_LIST_KIND)),
      ),
      [AGENT_WORKSPACE_QUERY.STARTED_BY]: EffectSchema.optionalKey(EffectSchema.String),
      [AGENT_WORKSPACE_QUERY.TASK_STATUS]: EffectSchema.optionalKey(taskStatusSchema),
      [AGENT_WORKSPACE_QUERY.PULL_REQUEST_REPOSITORY]: EffectSchema.optionalKey(
        EffectSchema.String,
      ),
      [AGENT_WORKSPACE_QUERY.PULL_REQUEST_NUMBER]: EffectSchema.optionalKey(pullRequestNumberQuery),
      [AGENT_WORKSPACE_QUERY.OFFSET]: EffectSchema.optionalKey(offsetQuery),
    }),
    output: agentWorkspaceListAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "list_agents",
        description: `List the agents of your workspace, on any task and started by any member, yourself left out: each with its id, title, model and effort, status (${Object.values(AGENT_STATUS).join(", ")}; completed means idle between turns, an agent never sent a message included) and why where it failed, its branch, one line of what it last did, its task and whether that is yours, whether it is archived, whether it is private (isPrivate: a private Manager or an agent on its tasks, which only that Manager's members see), and a Manager's face. The agents that matter to you come first: the agent that started you and the agents you started, then those on your task, then the rest, the newest started first, at most 50 a page, with nextOffset where more stand. Failed covers a session that ended for good, which no message reaches again: tell the developer, or start a new agent to go on from its work. An agent still running long after its last activity may have lost its session; a message to it refused as ended for good settles it as failed.`,
      },
      cli: {
        command: ["agent", "list"],
        description:
          "List a task's agents, or the workspace's coding agents and Managers a page at a time, newest first (with --words, Managers first), narrowed by the filters",
        flagByInput: {
          kind: { name: "kind", description: "Only the Managers, or only the coding agents" },
          taskStatus: {
            name: "task-status",
            description: "Only the agents on a task that stands here",
          },
          words: {
            name: "words",
            description:
              "Only the agents whose title, task's name, repository, or (for a Manager) instructions hold each of these words",
          },
          repository: {
            name: "repo",
            description: "Only the agents working in this repository, owner/name",
          },
          startedBy: {
            name: "started-by",
            description: "Only the agents this member started, by account id",
          },
          offset: {
            name: "offset",
            description: "How many matching agents to pass over: the nextOffset a list printed",
          },
        },
      },
      memberTool: {
        name: "list_agents",
        description: `List the Vespin agents (coding agents and Managers) of a workspace the member belongs to, on any task and started by any member: each with its id, its title (how the member sees it named), the model and effort it runs on with the model's name to say it by, its status (${Object.values(AGENT_STATUS).join(", ")}; completed means idle between turns, an agent never sent a message included) and why where it failed, its repository and the branch its sandbox is on if a turn has ended, one line of what it last did and when (lastActivityAt), a Manager's owns (the first line of its instructions), its task (id and name; null for one the member cannot open), and whether it is archived; the newest started first, or with words the Managers first and then the newest started, at most 50 a page, with nextOffset where more stand, which offset reads the next page by. Pass words to search by words of an agent's title, its task's name, its repository, or a Manager's instructions, a repository for one repository's agents, manager true for the Managers alone, status for the agents at work now or idle, archived, startedBy, taskStatus, or pullRequest to narrow it further, or a taskId for one task's agents. Leave workspace out to list every workspace the member belongs to in one answer: workspaces, one group each in the order list_workspaces answers them, each naming its workspace (id, slug, name, keyPrefix) beside that workspace's own list, at most 20 agents a group, with nextOffset where more stand, which offset reads on by with that workspace named; once the answer passes about 60000 characters, each group left answers cut instead, to list by naming its workspace, and omittedWorkspaces counts those past even that, which list_workspaces names. A taskId alone names its workspace. Failed covers a session that ended for good, which no message reaches again; an agent still running long after its last activity may have lost its session.`,
      },
    },
  }),
  query({
    name: "agents.listOfTask",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASKS_PATH}/{id}/agents`,
    input: EffectSchema.Struct({
      id: EffectSchema.String,
      [AGENT_LIST_QUERY.ARCHIVED]: archivedQuery,
    }),
    output: agentListAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.start",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASKS_PATH}/{id}/agents`,
    input: exactBodyInput(idParams, agentStartRequestSchema),
    output: startAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MAXIMUM_START_BODY_BYTES,
    refuses: START_REFUSALS,
    expose: {
      agentTool: {
        name: "start_agent",
        description:
          "Start a new agent on a task of your workspace, on its description or on the prompt given in its place. The start leaves the task's assignee and status as they stand, and the agent's first turn moves the task to In progress from any other status, as every agent's turn does. Start it on the task you work on, by your own taskId, for any part of that task's work, even one that runs apart from yours, so its branch, pull request, and transcript stand under that task; name another task only for work unrelated to it, or where the developer asked for that, and for work that should stand as a task of its own, make it with create_task first. Look first with list_agents and list_tasks by a word of the project's name, and reuse a Manager or task that fits rather than making another. This one call carries everything the agent is told as it starts, and it sets to work at once, so never follow it with a message to the agent unless there is something new to say. It answers the agent's model, effort, permissionMode, and runsOn, whether named or your own. The agent messages you when it finishes or needs you. It carries the connected apps and MCP servers of the developer you work for, or on a teammate's Mac that teammate's, whoever asked for the work. A rejected model or effort lists the choices, which list_models lists beforehand. Use from to continue an agent that failed, ended, or ran out of context, again if need be, or to fork one; that start copies its work and summarizes its transcript, so it may take a minute to answer.",
      },
      cli: {
        command: ["agent", "start"],
        description: "Start an agent on a task, handed its description or a prompt",
        flagByInput: {
          "params.id": CLI_INPUT.TASK,
          "body.prompt": {
            name: "file",
            description: "The prompt, from a file or - for stdin (default: the task's description)",
          },
          "body.model": {
            name: "model",
            description: "The model to run on, by its catalog id, with --effort",
          },
          "body.effort": CLI_INPUT.EFFORT,
          "body.branch": {
            name: "branch",
            description:
              "The branch to clone the agent's checkout at, already on GitHub (default: the repository's default branch)",
          },
        },
      },
      memberTool: {
        name: "start_agent",
        description:
          "Start a new coding agent as the member, carrying their connected apps and MCP servers, or on a teammate's Mac as that teammate, carrying theirs: on a task they can open by its taskId, on the task's description itself with no prompt, or on the prompt given in the description's place, with the note after either; make a task for it first with create_task, or rather find the task that fits it first. The start leaves the task's assignee and status as they stand, and the agent's first turn moves the task to In progress from any other status, as every agent's turn does. No start names who pays: each turn of a cloud agent runs on the first of the member's subscriptions and API keys for the model's provider, in the order Settings keeps them, that has room (where none has, its first API key, or with no key the subscription whose limit resets soonest), and moves to the next when one hits its limit, which may switch it between a subscription and an API key; an agent on a device runs on that machine's own login whatever the member keeps. This one call carries everything the agent is told as it starts, and the agent sets to work on it at once. Its checkout is the branch named, which must already be on GitHub, and every start on a task with a repository but one from another agent names it; list_repositories answers each one's defaultBranch. It runs on the model and effort named, as the member is offered them, or with neither named on the member's default, the same the app starts on; list_models lists them. With from, it starts from another agent instead: continue an agent that failed, ended, or ran out of context with mode continue, which hands it over and stops it, or fork one with mode fork at a messageId to try another direction while it goes on. It answers once the agent's session is open, which may take a minute or two.",
      },
    },
  }),
  mutation({
    name: "agents.createManager",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MANAGERS_PATH,
    input: exactInput(managerCreateRequestSchema),
    output: startAnswerSchema,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MANAGER_CREATE_BODY_BYTES,
    refuses: START_REFUSALS,
    expose: {
      agentTool: {
        name: "create_manager",
        description:
          "Make a new Manager in your workspace, owned by the member who started you, only when a member asks you for one. A Manager such as the Chief of Staff may make one from a starter template, as when it suggests a team; the template fills in what you leave out. Pass privateTo for a private Manager, which only a member's Chief of Staff makes. To suggest one they didn't ask for, pass propose: true, which sends them a card to approve it or edit it first. It introduces itself to the member when made; to hand it work, message it with message_agent after. Look first with list_agents and list_tasks by a word of the project's name, and reuse a Manager or task that fits rather than making another. It answers the new Manager's id and mention link.",
      },
      cli: {
        command: ["manager", "create"],
        description:
          "Make a Vespin Manager in the workspace, owned by you, as the app's New Manager does; it introduces itself in its chat. Run `vespin manager list` first and reuse one that owns the area. Each call makes another",
        flagByInput: {
          name: { name: "name", description: "Its name, its title from the start" },
          instructions: {
            name: "instructions",
            description:
              "Its standing instructions, from a file or - for stdin: what it owns and how it works, its first line saying what it owns",
          },
          model: { name: "model", description: "The model it runs on, with --effort" },
          effort: CLI_INPUT.EFFORT,
          privateTo: {
            name: "member",
            description:
              "Someone else who can open it, by email, name, or account id, which makes it private; again for each",
          },
        },
      },
      memberTool: {
        name: "create_manager",
        description:
          "Make a new Manager in a workspace the member belongs to, as the member's own New Manager would: owned by them, from a name or a starter template, with its face, standing instructions (what it owns and how it works), and model where given, the member's default model where not. It introduces itself to the member when made; to hand it work, message it with message_agent after.",
      },
    },
  }),
  mutation({
    name: "agents.startFrom",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/agents`,
    input: exactBodyInput(idParams, agentStartRequestSchema),
    output: startAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MAXIMUM_START_BODY_BYTES,
    refuses: START_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "continue"],
        description:
          "Continue an agent as a new one on its task, handed its brief and transcript, as the app's Continue does; the agent is stopped and archived (one in a device's folder is only stopped), and the new one runs as you, on your own plan. --at forks it at a message instead, and it goes on",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.note": {
            name: "file",
            description:
              "A note handed to the new agent after the transcript, from a file or - for stdin",
          },
          "body.model": {
            name: "model",
            description: "The model to run on, with --effort (default: the agent's)",
          },
          "body.effort": CLI_INPUT.EFFORT,
        },
      },
    },
  }),
  query({
    name: "agents.readButton",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/buttons/{button}`,
    input: buttonParams,
    output: replyButtonViewSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.pressButton",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/buttons/{button}/press`,
    input: exactBodyInput(buttonParams, replyButtonSentSchema),
    output: replyButtonViewSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: PRESS_REFUSALS,
  }),
  query({
    name: "agents.read",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AGENT_PATH,
    input: idParams,
    output: agentPageAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "read_agent",
        description:
          "Read one agent of your workspace by its id, on any task and started by any member: what list_agents says of it, the branch it pushed and its pull request, whose mention is its link ready to paste, and a page of its whole transcript: each line sent to it under who sent it, what it said, and which tools it called on what, outputs left out, each entry cut to 4000 characters and the page to 16000, each of its own with the messageId of the message it stands in. The newest page comes first; pass the page's older as before to read back, its newer as after to read on, or from start for its first page. Pass includeInstructions: true to also read a Manager's resolved standing instructions on agent.instructions (for example, before editing them with update_agent). Read one to learn why an agent went quiet, what it is stuck on, or what was said to it, before you message it or decide what comes next. A status of completed means idle between turns, an agent never sent a message included. The agent is not told.",
      },
      cli: {
        command: ["agent", "view"],
        description: "Show an agent: where it stands, its branch, pull request, and checks",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
      memberTool: {
        name: "read_agent",
        description:
          "Read one Vespin agent, a coding agent or Manager the member can see, by its id, on any task and started by any member, in whichever of the member's workspaces it stands: what list_agents says of it, and the messages waiting in its queue, each by its id, its words cut short, how many files go with it, and whether a member holds it, with why the queue stands paused where it does. Pass includeInstructions: true to also read a Manager's resolved standing instructions on agent.instructions (for example, before editing them with update_agent). Read one to learn where an agent stands and whether it went quiet; read_agent_transcript reads what it said and did, read_manager_chat a Manager's chat as the member sees it, and read_agent_changes a coding agent's branch and pull request. A status of completed means idle between turns, an agent never sent a message included. The pictures the agent showed in its whole transcript come back after the answer as image content, the newest 4 at most and 2 MB together, each listed on pictures by its id and mediaType. Pass includePictures: false to leave them out when you only need where it stands. It only reads: the agent is not told.",
      },
    },
  }),
  mutation({
    name: "agents.change",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: AGENT_PATH,
    input: exactBodyInput(idParams, agentChangeRequestSchema),
    output: agentAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CHOICE_BODY_BYTES,
    refuses: CHANGE_REFUSALS,
    expose: {
      agentTool: {
        name: "update_agent",
        description:
          "Change an agent of your workspace by its id, as the developer's own menu, model chip, and composer would, for the developer you work for: rename it, move it to another model, effort, and context window from its next step, the window named wherever the model's list_models contextWindows are not empty, pin it, or replace the MCP servers switched off for it, or change a Manager's face or instructions as its Settings would (read another Manager's standing instructions first with read_agent and includeInstructions: true); the changes land together or not at all. Change a teammate's agent still in use only where the developer asked for it. A rejected model or effort lists the choices. Then say which agent you changed and how.",
      },
      cli: {
        command: ["agent", "update"],
        description:
          "Change an agent, one change a call: rename it, move it to another model, pin or unpin it, archive it or bring it back, or switch its MCP servers off",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.title": {
            name: "title",
            description: "Rename it; empty clears the title, so the model's name shows",
          },
          "body.model": {
            name: "model",
            description: "Move it to this model from its next step, with --effort",
          },
          "body.effort": CLI_INPUT.EFFORT,
          "body.pinned": {
            name: "pin",
            description: "Pin it in your sidebar, or --no-pin to unpin it; the pin is yours alone",
          },
          "body.archived": {
            name: "archive",
            description:
              "Archive it, stopping a turn still running, or --no-archive to bring it back; its transcript, branch, and pull request stay",
          },
          "body.reason": {
            name: "reason",
            description: "Why it is archived, shown on its archived banner, with --archive",
          },
          "body.disabledServers": {
            name: "disabled-servers",
            description: "An MCP server switched off for it, replacing the list; again for each",
          },
        },
      },
      memberTool: {
        name: "update_agent",
        description:
          "Change a coding agent or Manager the member can see, by its id, as the member's own menu, model chip, and composer would: rename it (empty clears the title), move it to another model and effort, and context window, from its next step, as list_models lists them, pin or unpin it in the member's sidebar, or replace the list of MCP servers switched off for it, or change a Manager's face or instructions (read its standing instructions first with read_agent and includeInstructions: true). Name at least one change, a model only with its effort and a contextWindow only with them, required where the model's list_models contextWindows are not empty; the changes land together or not at all. archived: true, with a reason and no other change, archives it as the member's Archive agent would: it is stopped first, as stop_agent would, its open asks are withdrawn, and it leaves every list but the archived ones and takes no message, its transcript, branch, and pull request kept; one on a member's device has its folder removed there, so what it never pushed is lost. One still starting is refused, and a Chief of Staff is never archived. archived: false, alone, brings it back: it starts no turn, its withdrawn asks stay withdrawn, and its paused queue stays paused until change_agent_queue resumes it.",
      },
    },
  }),
  mutation({
    name: "agents.remindThread",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${AGENT_PATH}/chat-threads/{thread}/remind`,
    input: exactBodyInput(threadParams, inboxRemindRequestSchema),
    output: agentThreadRemindAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: REMIND_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN],
  }),
  mutation({
    name: "agents.doneThread",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${AGENT_PATH}/chat-threads/{thread}/done`,
    input: exactBodyInput(threadParams, agentThreadDoneRequestSchema),
    output: agentThreadDoneAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: REMIND_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN],
  }),
  mutation({
    name: "agents.answerApproval",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/approvals/{approval}`,
    input: exactBodyInput(approvalParams, approvalAnswerRequestSchema),
    output: approvalAnswerAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: APPROVAL_BODY_BYTES,
    refuses: APPROVAL_ANSWER_REFUSALS,
  }),
  mutation({
    name: "agents.delete",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: AGENT_PATH,
    input: idParams,
    output: agentDeleteAnswerSchema,
    refuses: STOP_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "delete"],
        description:
          "Delete an agent for good, stopping it first; its branch and pull request on GitHub stay",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
      memberTool: {
        name: "delete_agent",
        description:
          "Delete a coding agent or Manager the member can see, by its id, for good, as the member's own Delete agent would: its transcript is deleted and its session ended, and nothing brings it back. It stops nothing: an agent starting or running is refused, and stop_agent stops it first. Its branch and pull request on GitHub stay, and so do a Manager's tasks, which everyone in the workspace can then open, a private Manager's included. A member's Chief of Staff is never deleted. Any member who can see an agent may delete it, as in the app. Delete only an agent the member asked you to; to put one away and keep it, archive it with update_agent's archived instead.",
      },
    },
  }),
  mutation({
    name: "agents.stop",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/stop`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: AGENT_STOP_REFUSALS,
    expose: {
      agentTool: {
        name: "stop_agent",
        description:
          "Stop an agent of your workspace by its id, as the developer's Stop button would: its turn under way is canceled, while the agent, its transcript, and its branch stay, and a later message starts a new turn. Stop an agent you or the developer started that is going the wrong way, or one the developer asked you to stop; never a teammate's agent still in use unless the developer asked for it. No agent stops itself. Every stop also cancels the agent's booked wakeup and pauses the messages queued for it until a member resumes them, even where `stopped` is false, an agent already idle. Then say which agent you stopped and why.",
      },
      cli: {
        command: ["agent", "stop"],
        description: "Stop an agent's turn; what it pushed stays",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
      memberTool: {
        name: "stop_agent",
        description:
          "Stop a coding agent or Manager the member can see, by its id, as their Stop button would: its turn under way is canceled and its status reads canceled, while the agent stays available, its transcript and branch kept, and a later message starts a new turn. Every stop also cancels the agent's booked wakeup and pauses a coding agent's queue until change_agent_queue resumes it, an idle agent's included. read_agent_transcript reads where it stopped.",
      },
    },
  }),
  mutation({
    name: "agents.clear",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/clear`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.AGENT_NOT_READY,
      HOSTED_API_ERROR.INVALID_REQUEST,
    ],
  }),
  mutation({
    name: "agents.boot",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/boot`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.INVALID_REQUEST,
    ],
  }),
  call({
    name: "agents.warm",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/warm`,
    input: EffectSchema.Struct({
      ...idParams.fields,
      chat: EffectSchema.optionalKey(agentChatHoldSchema.fields.chat),
      holder: EffectSchema.optionalKey(agentChatHoldSchema.fields.holder),
    }),
    output: agentWarmAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.rewind",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/rewind`,
    input: exactBodyInput(idParams, agentRewindRequestSchema),
    output: agentAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CHOICE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
      HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
      HOSTED_API_ERROR.DEVICE_REMOVED,
    ],
    expose: {
      cli: {
        command: ["agent", "rewind"],
        description:
          "Take an agent back to the moment before one of the lines sent to it, stopping it first; its checkout stays",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.messageId": {
            name: "message",
            description:
              "The line to go back to the moment before, by its message id (vespin agent logs <id> --json)",
          },
        },
      },
      memberTool: {
        name: "rewind_agent",
        description:
          "Rewind a coding agent the member can see, by its id, as the member's own Rewind would: it is taken back to just before one of the lines sent to it, as though that line and everything after it were never said, the workers it started since deleted. It stops no turn: an agent starting or running is refused, and stop_agent stops it first; it cancels a wakeup the agent booked and ends its idle runner. Its checkout and branch are left as they stand: only the conversation goes back. Name the line by the lineId read_agent_transcript names on it; a line sent while a turn was working is refused. Only the member who started an agent rewinds one on their own GitHub token, subscription, or Mac. message_agent then starts it again from there.",
      },
    },
  }),
  query({
    name: "agents.changes",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/changes`,
    input: EffectSchema.Struct({
      id: EffectSchema.String,
      number: EffectSchema.optionalKey(EffectSchema.String),
    }),
    output: agentChangesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
    expose: {
      agentTool: {
        name: "read_agent_changes",
        description:
          "Read what an agent of your workspace published, by its id, on any task and started by any member, your own agent id included, as its Pull request and Changes tabs show it: the repository it works in, the branch it pushed, and the pull request from it as GitHub holds it now, with its number, title, link, mention ready to paste, state (open, draft, merged, closed), the head commit it stands on (headSha), which a merge names, its checks (pending, passing, failing, none), the lines it adds and removes, who opened it, its reviewers and where each stands, its reviews that said something, and every file it changes in the order GitHub lists them, each with what became of it (added, modified, deleted, renamed) and the lines it adds and removes, truncated true where the list was cut short; the pull request is null where the agent opened none yet. otherPullRequests holds, the same way, its pull request in each other repository it pushed to, with that repository and branch, or notRead saying why one could not be read. Name a path among its files to read that file's patch as well, cut on a line at 40000 characters with how many were left out, or why GitHub carried none. It only reads: the agent is not told.",
      },
      cli: {
        command: ["agent", "diff"],
        description:
          "Print the diff of an agent's pull request, as GitHub holds it; --stat lists its files",
        flagByInput: {
          id: CLI_INPUT.AGENT,
          number: {
            name: "number",
            description: "Another pull request of the agent's repository, by its number",
          },
        },
      },
      memberTool: {
        name: "read_agent_changes",
        description:
          "Read what a coding agent the member can see published, by its id, as its Pull request and Changes tabs show it: the repository it works in, the branch it pushed, and the pull request from it as GitHub holds it now, with its number, title, link, mention ready to paste, state (open, draft, merged, closed), the head commit it stands on (headSha), which a merge names, its checks (pending, passing, failing, none), the lines it adds and removes, who opened it, its reviewers and where each stands, its reviews that said something, and every file it changes in the order GitHub lists them, each with what became of it (added, modified, deleted, renamed) and the lines it adds and removes, truncated true where the list was cut short; the pull request is null where the agent opened none yet. otherPullRequests holds, the same way, its pull request in each other repository it pushed to, with that repository and branch, or notRead saying why one could not be read. Name a path among its files to read that file's patch as well, cut on a line at 40000 characters with how many were left out, or why GitHub carried none. It only reads: the agent is not told.",
      },
    },
  }),
  query({
    name: "agents.turnChanges",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/turn-changes`,
    input: EffectSchema.Struct({ id: EffectSchema.String, messageId: wireUuidSchema }),
    output: agentTurnChangesAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
      HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
      HOSTED_API_ERROR.DEVICE_REMOVED,
    ],
  }),
  query({
    name: "agents.reviewOptions",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/review-options`,
    input: idParams,
    output: agentReviewOptionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "agents.workspaceTools",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/workspace-tools`,
    input: idParams,
    output: workspaceToolsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.setDefaultMachine",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${AGENT_PATH}/default-machine`,
    input: exactBodyInput(idParams, defaultMachineRequestSchema),
    output: workspaceToolsAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CHOICE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "agents.sandboxResume",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/sandbox/resume`,
    input: idParams,
    output: sandboxResumedAnswerSchema,
    refuses: SANDBOX_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "wake"],
        description:
          "Resume an agent's stopped cloud sandbox and start its runner, so it answers at once",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
      memberTool: {
        name: "wake_agent",
        description:
          "Wake the cloud sandbox of a coding agent the member can see, by its id, as the member's own Resume would: a stopped sandbox is resumed from its snapshot with its files, and the agent's runner is started where none runs, so its next message, shell, or shared port answers at once. A sandbox already running is left as it is, and one never opened stays starting until the agent's first command. An archived agent is not woken.",
      },
    },
  }),
  mutation({
    name: "agents.sandboxReset",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/sandbox/reset`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.AGENT_NOT_READY,
      HOSTED_API_ERROR.INVALID_REQUEST,
    ],
  }),
  query({
    name: "agents.terminals",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TERMINALS_PATH,
    input: idParams,
    output: terminalsAnswerSchema,
    refuses: SANDBOX_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "shells"],
        description: "List an agent's run action shells, oldest first",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
    },
  }),
  mutation({
    name: "agents.openTerminal",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: TERMINALS_PATH,
    input: exactBodyInput(idParams, terminalCreateRequestSchema),
    output: terminalCreatedAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    successStatus: 201,
    bodyCapBytes: TERMINAL_BODY_BYTES,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.renameTerminal",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: `${TERMINALS_PATH}/{terminal}`,
    input: exactBodyInput(terminalParams, terminalRenameRequestSchema),
    output: terminalsAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: TERMINAL_BODY_BYTES,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.runAction",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: RUN_ACTION_PATH,
    input: runActionParams,
    output: terminalCreatedAnswerSchema,
    refuses: SHELL_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "run"],
        description:
          "Run one of a cloud agent's repository's run actions in its sandbox, or stop it with --stop",
        flagByInput: {
          id: CLI_INPUT.AGENT,
          action: {
            name: "action",
            description: "The run action's id, as `vespin setup actions` lists it",
          },
        },
      },
      memberTool: {
        name: "run_action",
        description:
          "Run one of the workspace's run actions in a coding agent's cloud sandbox, by the agent's id and the action's, as the member's press in the agent's Run menu would: its command runs from its repository's checkout with the workspace's environment variables in a Terminal tab of its own, and an action already running is left running rather than started twice. Only a cloud agent has them, and a Manager with no repository has none. A sandbox that is not running is refused, never woken; wake_agent wakes it. Only the member who started an agent runs one on their own GitHub token. list_agent_ports then names a server it started.",
      },
    },
  }),
  mutation({
    name: "agents.stopRunAction",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${RUN_ACTION_PATH}/stop`,
    input: runActionParams,
    output: terminalsAnswerSchema,
    refuses: SHELL_REFUSALS,
    expose: {
      memberTool: {
        name: "stop_run_action",
        description:
          "Interrupt what a run action runs in a coding agent's cloud sandbox, by the agent's id and the action's, as the member's Stop in the agent's Run menu would, even one removed from its repository's list since it started; its Terminal tab stays open. Only the member who started an agent stops one on their own GitHub token.",
      },
    },
  }),
  query({
    name: "agents.runActionOutput",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${RUN_ACTION_PATH}/output`,
    input: EffectSchema.Struct({
      ...runActionParams.fields,
      at: EffectSchema.optionalKey(offsetQuery),
    }),
    output: runActionOutputAnswerSchema,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.endTerminal",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${TERMINALS_PATH}/{terminal}`,
    input: terminalParams,
    output: terminalsAnswerSchema,
    refuses: SHELL_REFUSALS,
  }),
] as const;
