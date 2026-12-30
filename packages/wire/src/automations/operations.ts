import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  AUTOMATION_BOUNDS,
  AUTOMATION_LIST_QUERY,
  AUTOMATION_WEBHOOK,
  automationAnswerSchema,
  automationChangeRequestSchema,
  automationCreateRequestSchema,
  automationDaySchema,
  automationDeletedAnswerSchema,
  automationListAnswerSchema,
  automationRunAnswerSchema,
  automationRunDailyAnswerSchema,
  automationRunRequestSchema,
  automationRunsAnswerSchema,
  automationWorkspaceRunsAnswerSchema,
} from "./automation-wire.js";

const BODY_BYTES = AUTOMATION_BOUNDS.MAX_PROMPT_CHARS * 6 + 16_384;

const RUN_BODY_BYTES =
  AUTOMATION_WEBHOOK.MAX_BODY_BYTES * 6 + AUTOMATION_BOUNDS.MAX_KEY_CHARS * 4 + 256;

export const AUTOMATIONS_PATH = "/api/automations";

export const AUTOMATION_WORKSPACE_RUNS_PATH = "/api/automation-workspace-runs";

const AUTOMATION_PATH = `${AUTOMATIONS_PATH}/{id}` as const;

const pathId = { id: EffectSchema.String };

const SINCE = 36;

const SUCCESS_STATUS = { OK: 200, CREATED: 201 } as const;

const REPOSITORY_REFUSALS = [
  HOSTED_API_ERROR.NO_REPOSITORY,
  HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
  HOSTED_API_ERROR.GITHUB_UNANSWERED,
] as const;

const TRIGGER_REFUSALS = [
  HOSTED_API_ERROR.TRIGGER_UNAVAILABLE,
  HOSTED_API_ERROR.TRIGGER_NOT_CONNECTED,
] as const;

const automationListQuerySchema = EffectSchema.Struct({
  [AUTOMATION_LIST_QUERY.TASK_ID]: EffectSchema.optionalKey(
    automationCreateRequestSchema.fields.taskId.schema,
  ),
  [AUTOMATION_LIST_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export const automationOperations = [
  query({
    name: "automations.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AUTOMATIONS_PATH,
    input: automationListQuerySchema,
    output: automationListAnswerSchema,
    expose: {
      agentTool: {
        name: "list_automations",
        description:
          "List the automations of your workspace that the developer you work for may read, newest first: each with its id, name, whether it is on, its trigger, the start of its prompt, the model and effort its runs take, its repositories, where its runs land, its scope, when it is next due, its newest run, and whether the developer made it. Name an automationId to read that one whole, its prompt in full and its newest runs, each with why it was skipped or failed and the agent it started, or an agentId to list only those whose runs land on that agent. An automation fires on a schedule, a GitHub event, a webhook, a Sentry event, or a new Slack message, and starts an agent on its prompt, as its creator.",
      },
      cli: {
        command: ["automation", "list"],
        description: "List the workspace's automations you may read, newest first",
        flagByInput: {
          taskId: {
            name: "task",
            description: "Only the automations made on this task, by its id, number, or key",
          },
        },
      },
      memberTool: {
        name: "list_automations",
        description:
          "List the automations of a workspace the member belongs to that the member may read, newest first: each with its id, name, whether it is on, its trigger, the start of its prompt, the model and effort its runs take, its repositories, where its runs land, its scope, when it is next due, its newest run, and whether the member made it (madeByYourDeveloper). Name an automationId to read that one whole, in whichever of the member's workspaces it stands, its prompt in full and its newest runs, each with why it was skipped or failed and the agent it started. An automation fires on a schedule, a GitHub event, a webhook, or a Sentry event, and starts an agent on its prompt, as its creator.",
      },
    },
  }),
  mutation({
    name: "automations.create",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: AUTOMATIONS_PATH,
    input: exactInput(automationCreateRequestSchema),
    output: automationAnswerSchema,
    successStatus: SUCCESS_STATUS.CREATED,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.ID_TAKEN,
      ...REPOSITORY_REFUSALS,
      ...TRIGGER_REFUSALS,
    ],
    expose: {
      agentTool: {
        name: "save_automation",
        description:
          "Make or change an automation of your workspace, as the automations page would. Leave automationId out to make one for the developer you work for: each time its trigger fires, Vespin starts an agent on its prompt, in its repositories or in none, on its creator's keys and connections, on a task of its own with no one watching, or hands the run to the one agent named. It is on as it is made, and runs as the developer. Making one takes its name, prompt, trigger, scope, and archiveSuccessful, and its repositories, model, effort, and the machine its runs start on (runsOn): none is taken from where you work or the developer's defaults; list_models answers the models and efforts, and list_machines the machines. With agentId, repositories, model, effort, and runsOn may be left out, since each run goes to that agent as it stands, on its own model and machine; repositories then default to its repository. Give automationId to change that automation: what you leave out stands, null clears agentId, and a trigger or list given replaces the one standing whole. One fired by Sentry needs Vespin's Sentry integration installed on the workspace first, and one fired by Slack its Slack bot connected. Make one when the developer asks for it, or one whose runs land on your own agentId for a recurring check you own, and change one only where the developer asked; never otherwise on your own. To suggest a new one they didn't ask for, pass propose: true, which sends them a card to approve it or edit it first. Read list_automations first so you make none they already have. The answer's created says whether it made one. When you tell the developer about one you made or changed, link its name by the id answered.",
      },
      cli: {
        command: ["automation", "create"],
        description: "Make an automation that starts an agent on its prompt each time it fires",
        flagByInput: {
          name: { name: "name", description: "The automation's name" },
          taskId: {
            name: "task",
            description: "Make it on a task, whose repository it takes, by its id, number, or key",
          },
          trigger: { name: "trigger", description: "The trigger, as JSON" },
          repositories: {
            name: "repository",
            description: "owner/name a run works in, the first where it starts; repeat for more",
          },
          scope: { name: "scope", description: "Yours alone (personal) or the workspace's" },
        },
      },
      memberTool: {
        name: "save_automation",
        description:
          "Make or change an automation, as the member's own automations page would. Leave automationId out to make one in a workspace the member belongs to: each time its trigger fires, Vespin starts an agent on its prompt, in its repositories or in none, on the member's keys and connections, on a task of its own with no one watching, or hands the run to the one agent named. It is on as it is made, runs as the member, and the desktop shows it as one they made. Making one takes its workspace, name, prompt, trigger, scope, and archiveSuccessful, and its repositories, model, effort, and the machine its runs start on (runsOn): none is taken from the member's defaults; list_models answers the models and efforts, and list_machines the machines. With agentId, repositories, model, effort, and runsOn may be left out, since each run goes to that agent as it stands, on its own model and machine; repositories then default to its repository. Give automationId, as list_automations answered it, to change that automation in whichever of the member's workspaces it stands: what you leave out stands, null clears agentId, and a trigger or list given replaces the one standing whole. A personal automation is its creator's alone to change, and a workspace's its creator's, owners', and admins'; enabled alone, which pauses or resumes it, is open to more of the workspace. One fired by Sentry needs Vespin's Sentry integration installed on the workspace first. A webhook trigger is made only on the automations page in Vespin, which shows its secret once, so no answer here carries one. Make or change one when the member asks for it, and read list_automations first so you make none they already have. The answer's created says whether it made one.",
      },
    },
  }),
  query({
    name: "automations.read",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AUTOMATION_PATH,
    input: EffectSchema.Struct(pathId),
    output: automationAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["automation", "view"],
        description: "Show an automation: its trigger, prompt, and newest runs",
        flagByInput: {
          id: CLI_INPUT.AUTOMATION,
        },
      },
    },
  }),
  mutation({
    name: "automations.change",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: AUTOMATION_PATH,
    input: exactBodyInput(EffectSchema.Struct(pathId), automationChangeRequestSchema),
    output: automationAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      ...REPOSITORY_REFUSALS,
      ...TRIGGER_REFUSALS,
    ],
    expose: {
      cli: {
        command: ["automation", "update"],
        description: "Change an automation; options you leave out stay unchanged",
        flagByInput: {
          "params.id": CLI_INPUT.AUTOMATION,
          "body.name": { name: "name", description: "Its new name" },
          "body.enabled": { name: "enable", description: "Resume it, or --no-enable to pause it" },
          "body.trigger": { name: "trigger", description: "The trigger, as JSON" },
          "body.repositories": {
            name: "repository",
            description: "owner/name a run works in, the first where it starts; repeat for more",
          },
          "body.scope": { name: "scope", description: "Yours alone (personal) or the workspace's" },
        },
      },
    },
  }),
  mutation({
    name: "automations.remove",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: AUTOMATION_PATH,
    input: EffectSchema.Struct(pathId),
    output: automationDeletedAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      agentTool: {
        name: "delete_automation",
        description:
          "Delete an automation of your workspace with its history of runs, by its id as list_automations answered it, as its Delete on the automations page would; the agents its runs started stay. Delete one only when the developer asks for it, and pause one with save_automation where they only want it to stop.",
      },
      cli: {
        command: ["automation", "delete"],
        description: "Delete an automation and its runs' history; the agents it started stay",
        flagByInput: {
          id: CLI_INPUT.AUTOMATION,
        },
      },
      memberTool: {
        name: "delete_automation",
        description:
          "Delete an automation the member may delete, with its history of runs, by its id as list_automations answered it, in whichever of the member's workspaces it stands, as its Delete on the automations page would; the agents its runs started stay. A personal automation is its creator's alone, and a workspace's its creator's, owners', and admins'. Delete one only when the member asks for it, and pause one with save_automation's enabled false where they only want it to stop.",
      },
    },
  }),
  mutation({
    name: "automations.run",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AUTOMATION_PATH}/run`,
    input: exactBodyInput(EffectSchema.Struct(pathId), automationRunRequestSchema),
    output: EffectSchema.Struct({
      status: EffectSchema.Literals([SUCCESS_STATUS.OK, SUCCESS_STATUS.CREATED]),
      body: automationRunAnswerSchema,
    }),
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: RUN_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      agentTool: {
        name: "run_automation",
        description:
          "Run an automation of your workspace now, by its id as list_automations answered it, as its Run now on the automations page would: one run, whatever its trigger, starting its agent on its prompt as a scheduled run would, or handing it to the one agent it names. Run one when the developer asks for it, such as to try an automation just made, never otherwise on your own.",
      },
      cli: {
        command: ["automation", "run"],
        description: "Run an automation now, through the guards a firing takes",
        flagByInput: {
          "params.id": CLI_INPUT.AUTOMATION,
        },
      },
      memberTool: {
        name: "run_automation",
        description:
          "Run an automation the member may run now, by its id as list_automations answered it, in whichever of the member's workspaces it stands, as its Run now on the automations page would: one run, whatever its trigger, starting its agent on its prompt as its creator, as a scheduled run would, or handing it to the one agent it names. A personal automation is its creator's to run, and a workspace's every member's. Run one when the member asks for it, such as to try an automation just made.",
      },
    },
  }),
  query({
    name: "automations.runs",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AUTOMATION_PATH}/runs`,
    input: EffectSchema.Struct({ ...pathId, before: EffectSchema.optionalKey(wireUuidSchema) }),
    output: automationRunsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "automations.runsDaily",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AUTOMATION_PATH}/runs/daily`,
    input: EffectSchema.Struct({
      ...pathId,
      from: EffectSchema.optionalKey(automationDaySchema),
      to: EffectSchema.optionalKey(automationDaySchema),
    }),
    output: automationRunDailyAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "automations.workspaceRuns",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AUTOMATION_WORKSPACE_RUNS_PATH,
    input: EffectSchema.Struct({
      workspaceId: EffectSchema.NonEmptyString,
      before: wireUuidSchema,
    }),
    output: automationWorkspaceRunsAnswerSchema,
  }),
] as const;
