import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type Automation,
  listAutomationRuns,
  listAutomations,
  readAutomation,
} from "@repo/database/models/automation-store";
import { type Device, devicesSeenSince } from "@repo/database/models/device-store";
import { workspaceIntegrationInstallations } from "@repo/database/models/integration-installation-store";
import { workspaceSlackInstallation } from "@repo/database/models/slack-installation-store";
import { ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_MACHINE,
  type AgentRunsOnRequest,
  disabledServersSchema,
} from "@repo/features/agent-wire";
import { automationTriggerText } from "@repo/features/automation-list-model";
import { readSchedule, SCHEDULE_REFUSAL } from "@repo/features/automation-schedule";
import {
  AUTOMATION_ACTION,
  AUTOMATION_BOUNDS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationAction,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationTarget,
  automationActionSchema,
  automationCreateRequestSchema,
  automationScopeSchema,
  GITHUB_TRIGGER_EVENT,
  type GitHubTriggerEvent,
  githubTriggerSchema,
  scheduleTriggerSchema,
  sentryTriggerSchema,
  slackTriggerSchema,
} from "@repo/features/automation-wire";
import { integrationConnectionOf } from "@repo/features/integration-wire";
import { cleanMachineName } from "@repo/features/machine-name";
import { type ModelChoice, modelChoiceSchema } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETUP_PROPOSAL_KIND } from "@repo/features/setup-proposal-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import type { SandboxRegistry } from "@repo/sandbox";
import { isRecord, isWireArray } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Clock, Effect, Option, Predicate, Result, Schema, Struct } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  changeAutomationAs,
  checkedAutomationCreate,
  createAutomationAs,
  removeAutomationAs,
  runAutomationNowAs,
  runSummaries,
  summaryOf,
} from "../automations/automation-writes.js";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import { SERVER_AUTOMATION_SOURCE } from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import type { SlackBot } from "../slack/slack-bot.js";
import { joinTriggerChannels, type SlackChannelStanding } from "../slack/slack-channels.js";
import { SentryApp } from "../triggers/sentry/sentry-app-config.js";
import {
  AGENT_TOOL_REFUSAL,
  type AgentCall,
  type AgentReadCall,
  AUTOMATION_RUNS_ON,
  agentToolRejected,
  callerAgent,
  callerUserId,
  callerWorkspace,
  modelChoiceRefusalWords,
  orStoreRefusal,
} from "./agent-tools.js";
import {
  answerReachOf,
  onPrivateSide,
  PUBLIC_READ_ONLY,
  privateToAnother,
  publicOrOwnAgentIds,
  seesSide,
  writesAgent,
  writesSide,
} from "./answer-reach.js";
import { calledId } from "./called-id.js";
import { causeCarriedBy, inheritedAll, linkCause } from "./coder-host/from-message.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { acceptedAgentChoice } from "./coder-host/start.js";
import { PROPOSE_INPUT, proposalCardPosted } from "./proposal-cards.js";
import { workspaceAgent } from "./workspace-agents.js";

const RUNS_READ = 10;

const LISTED_PROMPT_CHARS = 300;

const IN_THE_CLOUD_WORDS = JSON.stringify({ machine: AGENT_MACHINE.VERCEL });

export const AUTOMATION_TOOL_REFUSAL = {
  PRIVATE_PROPOSE:
    "Not made: a private Manager and the agents on its tasks save an automation themselves; call " +
    "again without propose.",
  UNREADABLE_CREATE:
    `Not made: give a name of at most ${AUTOMATION_BOUNDS.MAX_NAME_CHARS} characters, a prompt ` +
    `of at most ${AUTOMATION_BOUNDS.MAX_PROMPT_CHARS}, and a trigger: a schedule as ` +
    '{"kind":"schedule","cron":"<five-field cron>","timezone":"<IANA zone>"} or once as ' +
    '{"kind":"schedule","at":"<YYYY-MM-DDTHH:mm>","timezone":"<IANA zone>"}, a GitHub event ' +
    'as {"kind":"github","event":"<event>","senders":["people"]} with the flags its event takes, ' +
    "a Sentry event as " +
    '{"kind":"integration","provider":"sentry","event":"alert-triggered"}, or a new Slack ' +
    'message as {"kind":"integration","provider":"slack","event":"message-posted",' +
    '"filters":{"channel":["#feedback"]}}; repositories as ' +
    `owner/name, [] for none; a model with one of its efforts, as ${AGENT_TOOL.LIST_MODELS} answers them; ` +
    "scope as personal or workspace; archiveSuccessful as true or false; " +
    `and runsOn as ${IN_THE_CLOUD_WORDS} or a device of the developer's by its name or its id.`,
  MISSING_CREATE:
    "Not made: leaving automationId out makes an automation, which takes its name, prompt, " +
    "trigger, scope, and archiveSuccessful, and its repositories, model, effort, and runsOn " +
    "unless agentId hands every run to one agent; none is taken from " +
    "where you work or from the developer's defaults. repositories is an array of owner/name the workspace's GitHub installation " +
    "reaches, the one you work in among them where the run should work there, or [] for none; " +
    `model is a catalog id and effort one of its efforts, as ${AGENT_TOOL.LIST_MODELS} answers them; ` +
    "scope is personal or workspace; archiveSuccessful is true or false; " +
    `runsOn is ${IN_THE_CLOUD_WORDS} for the cloud, or one of the developer's own devices as ` +
    `${AGENT_TOOL.LIST_MACHINES} lists it, with the runsOn to pass. Missing:`,
  GITHUB_FLAGS_MISSING:
    "Not run: a GitHub trigger names whose events fire it and whether a draft, a fork's pull " +
    "request, or a prerelease does, on the events each applies to; none has a default. senders " +
    "is an array of people, app-agents, and other-bots; drafts, forks, and prereleases are true " +
    "or false. Missing:",
  GITHUB_FLAG_EXTRA: "Not run: a GitHub trigger takes",
  UNREADABLE_PROPOSE: "Not made: pass propose as true to propose it, or leave it out to make it.",
  PROPOSE_CHANGE:
    "Not run: propose only proposes a new automation; leave automationId out to propose one, " +
    "or leave propose out to change one the developer asked you to change.",
  ENABLED_CREATE:
    "Not made: an automation is on as it is made, so enabled goes only with automationId; make " +
    "it, then pause it with its id where it should start paused.",
  UNREADABLE_UPDATE:
    `Not run: name the automation by the id ${AGENT_TOOL.LIST_AUTOMATIONS} answered, and at ` +
    "least one change, a model with its effort, both or neither, and runsOn, where given, as " +
    `${IN_THE_CLOUD_WORDS} or a device of its creator's by its name or its id.`,
  UNREADABLE_ID: `Not run: name the automation by the id ${AGENT_TOOL.LIST_AUTOMATIONS} answered.`,
  NO_AUTOMATION:
    "Not run: no automation of your workspace that the developer you work for may read has that " +
    `id; ${AGENT_TOOL.LIST_AUTOMATIONS} names them.`,
  NO_REPOSITORY:
    "Not run: a GitHub trigger fires on events of the automation's repositories, so name at " +
    "least one, as owner/name.",
  NOT_REACHABLE:
    "Not run: the GitHub installation connected to the workspace does not reach one of those " +
    "repositories; name ones it reaches.",
  GITHUB_UNANSWERED:
    "Not run: GitHub did not answer whether the workspace reaches those repositories. The call " +
    "may be made again.",
  CRON: "Not run: the schedule's cron is not five-field cron, such as 0 9 * * 1 for nine on Mondays.",
  TIMEZONE:
    "Not run: the schedule's time zone is not one the IANA database names, such as Europe/London.",
  AT: "Not run: a one-time schedule's at is not a date and time as YYYY-MM-DDTHH:mm, such as 2026-11-27T09:00.",
  PAST: "Not run: a one-time schedule's at is in the past; give a time in the future.",
  SENTRY_UNCONFIGURED:
    `Not run: this deployment of ${PRODUCT_NAME} has no Sentry integration configured, so no automation ` +
    "here may fire on Sentry's events; use a schedule or a GitHub event instead.",
  SENTRY_NOT_INSTALLED:
    `Not run: the workspace has not installed ${PRODUCT_NAME}'s Sentry integration, so no Sentry event ` +
    "would fire it. A workspace owner or admin installs it in Workspace settings › " +
    "Integrations › Sentry; make it once that is done.",
  SLACK_TRIGGER_NOT_CONNECTED:
    `Not run: the workspace has not connected ${PRODUCT_NAME}'s Slack bot, so no Slack message ` +
    "would fire it. A workspace owner or admin connects it in Workspace settings; make it once " +
    "that is done.",
  NO_AGENT:
    "Not run: no agent of your workspace has that agentId to hand each run to; " +
    `${AGENT_TOOL.LIST_AGENTS} names them, or leave agentId out for a new agent each run.`,
  WORKSPACE_SCOPE:
    "Not run: this is the developer's personal workspace, where every automation is theirs " +
    "alone; name scope personal.",
  INVALID:
    `Not run: ${PRODUCT_NAME} does not take the automation as asked. Check the trigger, the repositories, ` +
    "the scope, and the agentId.",
  UNKNOWN_SERVERS:
    "Not run: name each MCP server in disabledServers by its server name, such as `linear` for " +
    "`mcp__linear__…`; these name none:",
  UNAVAILABLE:
    "Not run: the automations could not be written just now. The call may be made again.",
} as const;

const AUTOMATION_ID = describeWire(
  wireUuidSchema,
  `The automation's id, as ${AGENT_TOOL.LIST_AUTOMATIONS} or ${AGENT_TOOL.SAVE_AUTOMATION} answered it.`,
);

const PROMPT = describeWire(
  automationActionSchema.fields.prompt,
  "Each run's first message; make it stand alone, since no one watches a run.",
);

const GITHUB_TRIGGER_FLAG = {
  SENDERS: "senders",
  DRAFTS: "drafts",
  FORKS: "forks",
  PRERELEASES: "prereleases",
} as const;

type GitHubTriggerFlag = (typeof GITHUB_TRIGGER_FLAG)[keyof typeof GITHUB_TRIGGER_FLAG];

const GITHUB_FLAGS: readonly GitHubTriggerFlag[] = Object.values(GITHUB_TRIGGER_FLAG);

const GITHUB_EVENT_FLAGS: Readonly<Record<GitHubTriggerEvent, readonly GitHubTriggerFlag[]>> = {
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED]: [
    GITHUB_TRIGGER_FLAG.SENDERS,
    GITHUB_TRIGGER_FLAG.DRAFTS,
    GITHUB_TRIGGER_FLAG.FORKS,
  ],
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED]: [
    GITHUB_TRIGGER_FLAG.SENDERS,
    GITHUB_TRIGGER_FLAG.DRAFTS,
    GITHUB_TRIGGER_FLAG.FORKS,
  ],
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED]: [
    GITHUB_TRIGGER_FLAG.SENDERS,
    GITHUB_TRIGGER_FLAG.DRAFTS,
    GITHUB_TRIGGER_FLAG.FORKS,
  ],
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED]: [
    GITHUB_TRIGGER_FLAG.SENDERS,
    GITHUB_TRIGGER_FLAG.FORKS,
  ],
  [GITHUB_TRIGGER_EVENT.ISSUE_OPENED]: [GITHUB_TRIGGER_FLAG.SENDERS],
  [GITHUB_TRIGGER_EVENT.ISSUE_LABELED]: [GITHUB_TRIGGER_FLAG.SENDERS],
  [GITHUB_TRIGGER_EVENT.PUSH]: [GITHUB_TRIGGER_FLAG.SENDERS],
  [GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED]: [
    GITHUB_TRIGGER_FLAG.SENDERS,
    GITHUB_TRIGGER_FLAG.PRERELEASES,
  ],
  [GITHUB_TRIGGER_EVENT.CHECK_FAILED]: [],
};

const GITHUB_EVENT_FLAGS_BY_NAME: ReadonlyMap<string, readonly GitHubTriggerFlag[]> = new Map(
  Object.entries(GITHUB_EVENT_FLAGS),
);

const toolGithubTriggerSchema = githubTriggerSchema.pipe(
  Schema.check(
    Schema.makeFilter((trigger) => {
      const takes = GITHUB_EVENT_FLAGS[trigger.event];

      return GITHUB_FLAGS.every((flag) =>
        takes.includes(flag) ? trigger[flag] !== undefined : !(flag in trigger),
      );
    }),
  ),
);

function eventsTaking(flag: GitHubTriggerFlag): string {
  return Object.values(GITHUB_TRIGGER_EVENT)
    .filter((event) => GITHUB_EVENT_FLAGS[event].includes(flag))
    .join(", ");
}

const TRIGGER = describeWire(
  Schema.Union([
    ...scheduleTriggerSchema.members,
    toolGithubTriggerSchema,
    sentryTriggerSchema,
    slackTriggerSchema,
  ]),
  "cron: five fields in an IANA timezone, as often as every minute; at: once, on that " +
    "zone's clock, then paused. GitHub: senders (people, app-agents for our agents, other-bots) " +
    "and drafts, forks, and prereleases are required on the events they apply to, and a refusal " +
    "names any missing; moments left out is every moment. Sentry: prefer alert-triggered, from " +
    `an alert rule whose action is "Send a notification via ${PRODUCT_NAME}"; issue-created ` +
    "ignores environment. Each filter matches any of its values, and all filters given must. " +
    "Slack: message-posted fires on each new top-level message in a channel the workspace's " +
    "Slack bot is in, channel by name or id; making it, giving it a trigger, or resuming it joins " +
    "the bot to each public one named, and the answer's slackChannels says of each whether it " +
    "is joined, needs-invite (private, not found, or closed to the bot: a person runs /invite " +
    "there unless the bot is already in it), or unanswered by Slack. Webhooks are made only on the automations page.",
);

const REPOSITORIES = describeWire(
  automationCreateRequestSchema.fields.repositories.schema,
  "owner/name, reached by the workspace's GitHub installation; runs start in the first. [] " +
    "for none, which a GitHub trigger cannot take.",
);

const MODEL = describeWire(
  modelChoiceSchema.fields.model,
  `Catalog id from ${AGENT_TOOL.LIST_MODELS}, given with effort.`,
);

const SERVERS = describeWire(
  disabledServersSchema,
  "MCP servers each run's agent is not handed, by server name (`linear` for `mcp__linear__…`); " +
    "the whole list.",
);

const RUNS_ON = describeWire(
  AUTOMATION_RUNS_ON,
  `Where each run's agent starts: ${IN_THE_CLOUD_WORDS} for the cloud, or ` +
    `${JSON.stringify({ machine: AGENT_MACHINE.DEVICE, device: "<name>" })} for one of the ` +
    "automation's creator's own devices (a Mac or a host) by its name, or " +
    `${JSON.stringify({ machine: AGENT_MACHINE.DEVICE, deviceId: "<id>" })} by its id; ` +
    `${AGENT_TOOL.LIST_MACHINES} lists each place with the runsOn to pass. A run that fires while ` +
    "its device is offline fails. It places each agent a run starts: a run handed to the one " +
    "agent named runs where that agent already runs.",
);

const SCOPE = describeWire(
  automationScopeSchema,
  "personal is for the creator's own use and workspace is shared with every member; any member may change, run, or delete either.",
);

const ARCHIVE_SUCCESSFUL = describeWire(
  Schema.Boolean,
  "Where each run starts a new agent, mark the run's task Done, archiving its agents, once every agent of the run succeeds and leaves no pull request or thread open.",
);

export const SAME_AGENT_CREATE_WORDS =
  "With agentId, repositories, model, effort, and runsOn may be left out, since each run goes " +
  "to that agent as it stands, on its own model and machine; repositories then default to its " +
  "repository.";

const AGENT_ID = describeWire(
  Schema.NullOr(wireUuidSchema),
  `Hand every run to this agent, by its ${AGENT_TOOL.LIST_AGENTS} id, so runs share its ` +
    "memory; null for a new agent each run, the default.",
);

const LIST_AUTOMATIONS_INPUT = Schema.Struct({
  automationId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      "One automation to read whole, its prompt in full and its newest runs, by the id this " +
        "tool answered; leave it out to list them all.",
    ),
  ),
  agentId: Schema.optionalKey(
    describeWire(wireUuidSchema, "Only the automations whose runs land on this agent, by its id."),
  ),
});

const AUTOMATION_FIELDS = {
  name: automationCreateRequestSchema.fields.name,
  prompt: PROMPT,
  trigger: TRIGGER,
  repositories: REPOSITORIES,
  model: MODEL,
  effort: modelChoiceSchema.fields.effort,
  disabledServers: SERVERS,
  agentId: AGENT_ID,
  scope: SCOPE,
  archiveSuccessful: ARCHIVE_SUCCESSFUL,
};

const CREATE_AUTOMATION_INPUT = Schema.Struct({
  ...Struct.mapOmit(
    AUTOMATION_FIELDS,
    ["name", "prompt", "trigger", "scope", "archiveSuccessful"],
    Schema.optionalKey,
  ),
  runsOn: Schema.optionalKey(RUNS_ON),
});

const UPDATE_AUTOMATION_INPUT = Schema.Struct({
  automationId: AUTOMATION_ID,
  enabled: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "false pauses it, true resumes it; missed firings are not run late.",
    ),
  ),
  ...Struct.map(AUTOMATION_FIELDS, Schema.optionalKey),
  runsOn: Schema.optionalKey(RUNS_ON),
});

const SAVE_AUTOMATION_INPUT = Schema.Struct({
  automationId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      `The automation to change, by its id as ${AGENT_TOOL.LIST_AUTOMATIONS} or this tool ` +
        "answered it. Leave it out to make a new automation.",
    ),
  ),
  enabled: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "With automationId: false pauses it, true resumes it; missed firings are not run late.",
    ),
  ),
  ...Struct.map(AUTOMATION_FIELDS, Schema.optionalKey),
  runsOn: Schema.optionalKey(RUNS_ON),
});

const DELETE_AUTOMATION_INPUT = Schema.Struct({ automationId: AUTOMATION_ID });

const RUN_AUTOMATION_INPUT = Schema.Struct({ automationId: AUTOMATION_ID });

const CREATE_REQUIRED = [
  "name",
  "prompt",
  "trigger",
  "repositories",
  "model",
  "effort",
  "scope",
  "archiveSuccessful",
  "runsOn",
] as const;

const SAME_AGENT_CREATE_REQUIRED = [
  "name",
  "prompt",
  "trigger",
  "scope",
  "archiveSuccessful",
] as const;

const readListAsked = Schema.decodeUnknownResult(LIST_AUTOMATIONS_INPUT);
const readCreateAsked = Schema.decodeUnknownResult(CREATE_AUTOMATION_INPUT);
const readProposeAsked = Schema.decodeUnknownResult(Schema.Struct({ propose: PROPOSE_INPUT }));

const readSaveAsked = Schema.decodeUnknownResult(
  Schema.Struct({ automationId: SAVE_AUTOMATION_INPUT.fields.automationId }),
);

const readUpdateAsked = Schema.decodeUnknownResult(UPDATE_AUTOMATION_INPUT);
const readDeleteAsked = Schema.decodeUnknownResult(DELETE_AUTOMATION_INPUT);
const readRunAsked = Schema.decodeUnknownResult(RUN_AUTOMATION_INPUT);

export const LIST_AUTOMATIONS_TOOL = {
  name: AGENT_TOOL.LIST_AUTOMATIONS,
  description:
    "List the automations of your workspace that the developer you work for may read, newest " +
    "first: each with its id, name, whether it is on, its trigger, the start of its prompt, the " +
    "model and effort its runs take, its repositories, where its runs land, its scope, " +
    "when it is next due, its newest run, and whether the developer made it. Name an " +
    "automationId to read that one whole, its prompt in full and its newest runs, each with why " +
    "it was skipped or failed and the agent it started, or an agentId to list only those whose " +
    "runs land on that agent. An automation fires on a schedule, a " +
    "GitHub event, a webhook, a Sentry event, or a new Slack message, and starts an agent on its prompt, as " +
    "its creator.",
  inputSchema: LIST_AUTOMATIONS_INPUT,
} as const;

export const SAVE_AUTOMATION_TOOL = {
  name: AGENT_TOOL.SAVE_AUTOMATION,
  description:
    "Make or change an automation of your workspace, as the automations page would. Leave " +
    "automationId out to make one for the developer you work for: each time its trigger fires, " +
    `${PRODUCT_NAME} starts an agent on its prompt, in its repositories or in none, on its ` +
    "creator's keys and connections, on a task of its own with no one watching, or hands the run " +
    "to the one agent named. It is on as it is made, and runs as the developer. Making one " +
    "takes its name, prompt, trigger, scope, and archiveSuccessful, and its repositories, model, " +
    "effort, and the machine its runs start on (runsOn): none is taken from where you work or " +
    `the developer's defaults; ${AGENT_TOOL.LIST_MODELS} answers the models and efforts, and ` +
    `${AGENT_TOOL.LIST_MACHINES} the machines. ${SAME_AGENT_CREATE_WORDS} Give automationId to ` +
    "change that automation: what you leave out stands, null clears agentId, and a trigger or " +
    "list given replaces the one standing whole. One fired by Sentry needs " +
    `${PRODUCT_NAME}'s Sentry integration installed on the workspace first, and one fired by ` +
    "Slack its Slack bot connected. Make one when the developer asks for it, or one whose runs " +
    "land on your own agentId for a recurring check you own, and change one only where the " +
    "developer asked; never otherwise on your own. To suggest a new one they didn't ask for, " +
    "pass propose: true, which sends them a card to approve it or edit it first. Read " +
    `${AGENT_TOOL.LIST_AUTOMATIONS} first so you make none they already have. The answer's ` +
    "created says whether it made one.",
  inputSchema: Schema.Struct({ ...SAVE_AUTOMATION_INPUT.fields, propose: PROPOSE_INPUT }),
} as const;

export const DELETE_AUTOMATION_TOOL = {
  name: AGENT_TOOL.DELETE_AUTOMATION,
  description:
    "Delete an automation of your workspace with its history of runs, by its id as " +
    `${AGENT_TOOL.LIST_AUTOMATIONS} answered it, as its Delete on the automations page would; ` +
    "the agents its runs started stay. Delete one only when the developer asks for it, and " +
    `pause one with ${AGENT_TOOL.SAVE_AUTOMATION} where they only want it to stop.`,
  inputSchema: DELETE_AUTOMATION_INPUT,
} as const;

export const RUN_AUTOMATION_TOOL = {
  name: AGENT_TOOL.RUN_AUTOMATION,
  description:
    `Run an automation of your workspace now, by its id as ${AGENT_TOOL.LIST_AUTOMATIONS} ` +
    "answered it, as its Run now on the automations page would: one run, whatever its trigger, " +
    "starting its agent on its prompt as a " +
    "scheduled run would, or handing it to the one agent it names. Run one when the developer " +
    "asks for it, such as to try an automation just made, never otherwise on your own.",
  inputSchema: RUN_AUTOMATION_INPUT,
} as const;

type AutomationToolServices =
  | SandboxRegistry
  | DatabaseServices
  | ModelCatalog
  | GitHubApp
  | HttpClient.HttpClient
  | SentryApp
  | SlackBot;

function refusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION;
    case HOSTED_API_ERROR.NO_REPOSITORY:
      return AUTOMATION_TOOL_REFUSAL.NO_REPOSITORY;
    case HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE:
      return AUTOMATION_TOOL_REFUSAL.NOT_REACHABLE;
    case HOSTED_API_ERROR.GITHUB_UNANSWERED:
      return AUTOMATION_TOOL_REFUSAL.GITHUB_UNANSWERED;
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return AUTOMATION_TOOL_REFUSAL.INVALID;
    default:
      return AUTOMATION_TOOL_REFUSAL.UNAVAILABLE;
  }
}

function unknownServers(input: UnparsedWireValue): readonly string[] {
  const named = isRecord(input) ? input.disabledServers : undefined;

  if (!isWireArray(named)) return [];

  return named.filter(
    (name): name is string =>
      Predicate.isString(name) && integrationConnectionOf(name) === undefined,
  );
}

function listedDevice(device: Device): string {
  return `${JSON.stringify(device.name)} (deviceId ${device.id})`;
}

function machineNameKey(name: string): string {
  return cleanMachineName(name).toLowerCase();
}

const runsOnOfAutomation = Effect.fnUntraced(function* (
  creatorId: string,
  runsOn: typeof AUTOMATION_RUNS_ON.Type,
  lead: string,
): Effect.fn.Return<Result.Result<AgentRunsOnRequest, string>, StoreFailure, DatabaseServices> {
  if (runsOn.machine === AGENT_MACHINE.VERCEL) return Result.succeed(runsOn);
  const devices = yield* devicesSeenSince(creatorId, new Date(0));

  if (devices.length === 0) {
    return Result.fail(
      `${lead}: its creator has no device registered to run agents on, and an automation's ` +
        `runs start on its creator's own machines. Run it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
    );
  }

  const matched =
    "device" in runsOn
      ? devices.filter((device) => machineNameKey(device.name) === machineNameKey(runsOn.device))
      : devices.filter((device) => device.id === runsOn.deviceId);

  const [only] = matched;

  if (matched.length === 1 && only !== undefined) {
    return Result.succeed({ machine: AGENT_MACHINE.DEVICE, deviceId: only.id });
  }

  const asked = "device" in runsOn ? `named ${JSON.stringify(runsOn.device)}` : "has that deviceId";

  const why =
    matched.length === 0
      ? `no device of its creator's ${"device" in runsOn ? "is " : ""}${asked}`
      : `${matched.length} devices of its creator's are ${asked}, so name the one you mean by its deviceId`;

  return Result.fail(
    `${lead}: ${why}, and an automation's runs start on its creator's own machines. Their ` +
      `devices: ${devices.map(listedDevice).join("; ")}. Name one by its name or its deviceId, ` +
      `or run it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  );
});

function missingCreateFields(input: UnparsedWireValue): readonly string[] {
  const named = isRecord(input) ? input : {};

  if (!Predicate.isString(named.agentId)) {
    return CREATE_REQUIRED.filter((field) => named[field] === undefined);
  }

  const missing = SAME_AGENT_CREATE_REQUIRED.filter((field) => named[field] === undefined);

  if (named.model !== undefined && named.effort === undefined) return [...missing, "effort"];

  if (named.effort !== undefined && named.model === undefined) return [...missing, "model"];

  return missing;
}

function githubFlagsRefused(input: UnparsedWireValue): WireRecord | undefined {
  const trigger = isRecord(input) ? input.trigger : undefined;

  if (!isRecord(trigger) || trigger.kind !== AUTOMATION_TRIGGER.GITHUB) return undefined;
  const event = trigger.event;
  const takes = Predicate.isString(event) ? GITHUB_EVENT_FLAGS_BY_NAME.get(event) : undefined;

  if (takes === undefined) return undefined;
  const missing = takes.filter((flag) => trigger[flag] === undefined);

  if (missing.length > 0) {
    return agentToolRejected(
      `${AUTOMATION_TOOL_REFUSAL.GITHUB_FLAGS_MISSING} ${missing.join(", ")} (${String(event)} takes ${takes.join(", ")}).`,
    );
  }

  const extra = GITHUB_FLAGS.filter((flag) => !takes.includes(flag) && flag in trigger);

  if (extra.length === 0) return undefined;

  return agentToolRejected(
    `${AUTOMATION_TOOL_REFUSAL.GITHUB_FLAG_EXTRA} ${extra
      .map((flag) => `${flag} only on ${eventsTaking(flag)}`)
      .join("; ")}; leave ${extra.join(", ")} out of one on ${String(event)}.`,
  );
}

function serversRefused(input: UnparsedWireValue): WireRecord | undefined {
  const unknown = unknownServers(input);

  return unknown.length === 0
    ? undefined
    : agentToolRejected(`${AUTOMATION_TOOL_REFUSAL.UNKNOWN_SERVERS} ${unknown.join(", ")}.`);
}

function isoOf(at: number | null): string | null {
  return at === null ? null : new Date(at).toISOString();
}

function runReading(run: AutomationRunSummary): WireRecord {
  return {
    id: run.id,
    firedBy: run.firing.kind,
    firedAt: isoOf(run.firedAt),
    status: run.status,
    reason: run.reason,
    agent:
      run.agent === null
        ? null
        : {
            id: run.agent.id,
            title: run.agent.title,
            status: run.agent.status,
            ...(run.agent.failureReason === undefined
              ? undefined
              : { failureReason: run.agent.failureReason }),
          },
  };
}

function landingOf(summary: AutomationSummary): WireRecord | string {
  const target = summary.target;

  if (target === undefined || target.kind === AUTOMATION_TARGET.NEW_AGENT) {
    return AUTOMATION_TARGET.NEW_AGENT;
  }

  return { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: target.agentId };
}

function automationReading(summary: AutomationSummary, whole: boolean): WireRecord {
  const { prompt } = summary.action;

  const shown =
    whole || prompt.length <= LISTED_PROMPT_CHARS
      ? prompt
      : `${prompt.slice(0, LISTED_PROMPT_CHARS)}…`;

  return {
    id: summary.id,
    name: summary.name,
    enabled: summary.enabled,
    trigger: { ...summary.trigger },
    prompt: shown,
    promptChars: prompt.length,
    model: summary.action.choice?.model ?? null,
    effort: summary.action.choice?.effort ?? null,
    disabledServers: [...(summary.action.disabledServers ?? [])],
    repositories: [...(summary.repositories ?? [])],
    runsOn: summary.runsOn ?? null,
    runsLandOn: landingOf(summary),
    scope: summary.scope ?? AUTOMATION_SCOPE.PERSONAL,
    archiveSuccessful: summary.archiveSuccessful ?? false,
    nextRunAt: isoOf(summary.nextRunAt),
    lastRun: summary.lastRun === null ? null : runReading(summary.lastRun),
    madeByYourDeveloper: summary.mine ?? false,
  };
}

const scheduleRefused = (
  trigger: { readonly kind: string } & Partial<{ cron: string; at: string; timezone: string }>,
) =>
  Effect.map(Clock.currentTimeMillis, (now) => {
    if (trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE) return undefined;
    const timezone = trigger.timezone ?? "";

    const read = readSchedule(
      trigger.at === undefined
        ? { cron: trigger.cron ?? "", timezone }
        : { at: trigger.at, timezone },
      new Date(now),
    );

    if (Result.isSuccess(read)) return undefined;

    switch (read.failure) {
      case SCHEDULE_REFUSAL.TIMEZONE:
        return AUTOMATION_TOOL_REFUSAL.TIMEZONE;
      case SCHEDULE_REFUSAL.AT:
        return AUTOMATION_TOOL_REFUSAL.AT;
      case SCHEDULE_REFUSAL.PAST:
        return AUTOMATION_TOOL_REFUSAL.PAST;
      case SCHEDULE_REFUSAL.CRON:
        return AUTOMATION_TOOL_REFUSAL.CRON;
    }
  });

const integrationRefused = Effect.fn("agents/automationIntegrationRefused")(function* (
  workspaceId: string,
  trigger: { readonly kind: string; readonly provider?: string },
) {
  if (trigger.kind !== AUTOMATION_TRIGGER.INTEGRATION) return undefined;

  if (trigger.provider === TRIGGER_PROVIDER.SLACK) {
    const installation = yield* workspaceSlackInstallation(workspaceId);

    return Option.isSome(installation)
      ? undefined
      : AUTOMATION_TOOL_REFUSAL.SLACK_TRIGGER_NOT_CONNECTED;
  }

  const app = yield* SentryApp;
  const configured = yield* Effect.result(app.workspaceSettings(workspaceId));

  if (Result.isFailure(configured)) return AUTOMATION_TOOL_REFUSAL.SENTRY_UNCONFIGURED;
  const installations = yield* workspaceIntegrationInstallations(workspaceId);

  const installed = installations.some(
    (row) =>
      row.provider === TRIGGER_PROVIDER.SENTRY &&
      row.status === INTEGRATION_INSTALLATION_STATUS.ACTIVE,
  );

  return installed ? undefined : AUTOMATION_TOOL_REFUSAL.SENTRY_NOT_INSTALLED;
});

function namedChoice(asked: {
  readonly model?: string;
  readonly effort?: string;
}): ModelChoice | undefined | null {
  if (asked.model === undefined && asked.effort === undefined) return undefined;

  if (asked.model === undefined || asked.effort === undefined) return null;

  return { model: asked.model, effort: asked.effort };
}

const choiceRefused = (
  userId: string,
  workspaceId: string,
  choice: ModelChoice | undefined,
  lead: string,
): Effect.Effect<string | undefined, never, DatabaseServices | ModelCatalog> =>
  choice === undefined
    ? Effect.succeed(undefined)
    : acceptedAgentChoice(userId, workspaceId, choice).pipe(
        Effect.as(undefined),
        Effect.catchTag("ModelChoiceRefused", (refused) =>
          Effect.succeed(modelChoiceRefusalWords(choice, refused, lead)),
        ),
        Effect.catch((refusal) => Effect.succeed(refusalWords(refusal))),
      );

interface Landing {
  readonly target: AutomationTarget;
  readonly repository: string | null;
}

const landingNamed = (
  userId: string,
  workspaceId: string,
  agentId: string | null | undefined,
  caller: Agent | undefined,
): Effect.Effect<Result.Result<Landing | undefined, string>, StoreFailure, DatabaseServices> => {
  if (agentId === undefined) return Effect.succeed(Result.succeed(undefined));

  if (agentId === null) {
    return Effect.succeed(
      Result.succeed({ target: { kind: AUTOMATION_TARGET.NEW_AGENT }, repository: null }),
    );
  }

  const reach = answerReachOf(caller);

  return Effect.map(workspaceAgent(userId, workspaceId, agentId, caller?.id), (found) => {
    if (Option.isNone(found) || privateToAnother(reach, found.value)) {
      return Result.fail(AUTOMATION_TOOL_REFUSAL.NO_AGENT);
    }

    if (!writesAgent(reach, found.value)) return Result.fail(PUBLIC_READ_ONLY);

    return Result.succeed({
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: found.value.id },
      repository: found.value.repository,
    });
  });
};

function sideOf({ privateManagerId }: Automation) {
  return { isPrivate: privateManagerId !== null, privateManagerId };
}

const answerableAutomations = (caller: Agent | undefined, automations: readonly Automation[]) =>
  Effect.map(
    publicOrOwnAgentIds(
      answerReachOf(caller),
      automations.flatMap(({ targetAgentId }) => (targetAgentId === null ? [] : [targetAgentId])),
    ),
    (reached) =>
      automations.filter(
        (each) =>
          seesSide(answerReachOf(caller), sideOf(each)) &&
          (each.targetAgentId === null || reached.has(each.targetAgentId)),
      ),
  );

const workspaceAutomation = (
  userId: string,
  workspaceId: string,
  id: string,
  caller: Agent | undefined,
) =>
  Effect.gen(function* () {
    const found = yield* readAutomation(userId, id);

    const [named] = yield* answerableAutomations(
      caller,
      Option.toArray(found).filter(({ organizationId }) => organizationId === workspaceId),
    );

    return Option.fromUndefinedOr(named);
  });

const writableAutomation = (
  userId: string,
  workspaceId: string,
  id: string,
  caller: Agent | undefined,
) =>
  Effect.map(workspaceAutomation(userId, workspaceId, id, caller), (found) => {
    if (Option.isNone(found)) return Result.fail(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION);

    return writesSide(answerReachOf(caller), sideOf(found.value))
      ? Result.succeed(found.value)
      : Result.fail(PUBLIC_READ_ONLY);
  });

export function runListAutomations(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AutomationToolServices> {
  const asked = readListAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_ID));
  }

  const { automationId, agentId } = asked.success;

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(call.caller);

      const found =
        automationId === undefined
          ? undefined
          : yield* workspaceAutomation(
              userId,
              workspace.value,
              automationId,
              callerAgent(call.caller),
            );

      if (found !== undefined && Option.isNone(found)) {
        return agentToolRejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION);
      }

      const read = yield* Effect.gen(function* () {
        if (found === undefined || automationId === undefined) {
          const listed = yield* hostedStoreOrUnavailable(
            Effect.flatMap(
              listAutomations(userId, { organizationId: workspace.value }),
              (automations) => answerableAutomations(callerAgent(call.caller), automations),
            ),
          );

          const landing =
            agentId === undefined
              ? listed
              : listed.filter(
                  (each) =>
                    each.targetKind === AUTOMATION_TARGET.SAME_AGENT &&
                    each.targetAgentId === agentId,
                );

          const summaries = yield* Effect.forEach(landing, (each) => summaryOf(userId, each));

          return {
            status: ACTION_RESULT_STATUS.ACCEPTED,
            automations: summaries.map((summary) => automationReading(summary, false)),
          };
        }

        const summary = yield* summaryOf(userId, found.value);

        const runs = yield* hostedStoreOrUnavailable(
          listAutomationRuns(userId, automationId, RUNS_READ),
        );

        return {
          status: ACTION_RESULT_STATUS.ACCEPTED,
          automation: automationReading(summary, true),
          runs: (yield* runSummaries(userId, runs)).map(runReading),
        };
      }).pipe(Effect.result);

      return Result.isSuccess(read) ? read.success : agentToolRejected(refusalWords(read.failure));
    }),
  );
}

type CreateAsked = typeof CREATE_AUTOMATION_INPUT.Type;

function createAskedOf(input: UnparsedWireValue): Result.Result<CreateAsked, WireRecord> {
  const missing = missingCreateFields(input);

  if (missing.length > 0) {
    return Result.fail(
      agentToolRejected(`${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} ${missing.join(", ")}.`),
    );
  }

  const flags = githubFlagsRefused(input);

  if (flags !== undefined) return Result.fail(flags);
  const asked = readCreateAsked(input);

  if (Result.isFailure(asked)) {
    return Result.fail(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_CREATE));
  }

  const servers = serversRefused(input);

  return servers === undefined ? Result.succeed(asked.success) : Result.fail(servers);
}

const automationPlanned = Effect.fnUntraced(function* (
  call: AgentCall,
  made: CreateAsked,
  workspaceId: string,
  userId: string,
) {
  const schedule = yield* scheduleRefused(made.trigger);

  if (schedule !== undefined) return Result.fail(schedule);
  const integration = yield* integrationRefused(workspaceId, made.trigger);

  if (integration !== undefined) return Result.fail(integration);
  const choice = namedChoice(made) ?? undefined;
  const model = yield* choiceRefused(userId, workspaceId, choice, "Not made");

  if (model !== undefined) return Result.fail(model);

  const runsOn =
    made.runsOn === undefined
      ? Result.succeed(null)
      : yield* runsOnOfAutomation(userId, made.runsOn, "Not made");

  if (Result.isFailure(runsOn)) return Result.fail(runsOn.failure);

  const landing = yield* landingNamed(userId, workspaceId, made.agentId, callerAgent(call.caller));

  if (Result.isFailure(landing)) return Result.fail(landing.failure);
  const agentRepository = landing.success?.repository ?? null;

  const action: AutomationAction = {
    kind: AUTOMATION_ACTION.AGENT,
    prompt: made.prompt,
    ...(choice === undefined ? undefined : { choice }),
    ...(made.disabledServers === undefined ? undefined : { disabledServers: made.disabledServers }),
  };

  return Result.succeed({
    request: {
      repositories: made.repositories ?? (agentRepository === null ? [] : [agentRepository]),
      name: made.name,
      trigger: made.trigger,
      action,
      scope: made.scope,
      ...(landing.success === undefined ? undefined : { target: landing.success.target }),
      archiveSuccessful: made.archiveSuccessful,
    },
    runsOn: runsOn.success,
  });
});

function createRefused(refusal: HostedRefusal, scope: CreateAsked["scope"]): WireRecord {
  return agentToolRejected(
    refusal.error === HOSTED_API_ERROR.INVALID_REQUEST && scope === AUTOMATION_SCOPE.WORKSPACE
      ? AUTOMATION_TOOL_REFUSAL.WORKSPACE_SCOPE
      : refusalWords(refusal),
  );
}

function savedAutomation(
  summary: AutomationSummary,
  created: boolean,
  slackChannels: readonly SlackChannelStanding[] | undefined,
): WireRecord {
  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    created,
    automation: automationReading(summary, false),
    ...(slackChannels === undefined
      ? undefined
      : { slackChannels: slackChannels.map((standing) => ({ ...standing })) }),
  };
}

function runCreateAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AutomationToolServices> {
  const asked = createAskedOf(input);

  if (Result.isFailure(asked)) return Effect.succeed(asked.failure);
  const made = asked.success;

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(call.caller);
      const id = calledId(userId, call.clientKey);

      const already = yield* workspaceAutomation(
        userId,
        workspace.value,
        id,
        callerAgent(call.caller),
      );

      if (Option.isSome(already)) {
        const kept = yield* summaryOf(userId, already.value).pipe(Effect.result);

        return Result.isSuccess(kept)
          ? savedAutomation(
              kept.success,
              true,
              yield* joinTriggerChannels(workspace.value, already.value.trigger),
            )
          : agentToolRejected(refusalWords(kept.failure));
      }

      const caller = callerAgent(call.caller);
      const privateManagerId = caller?.privateManagerId ?? null;

      if (caller !== undefined && onPrivateSide(caller) && privateManagerId === null) {
        return agentToolRejected(PUBLIC_READ_ONLY);
      }

      const planned = yield* automationPlanned(call, made, workspace.value, userId);

      if (Result.isFailure(planned)) return agentToolRejected(planned.failure);

      const written = yield* createAutomationAs(
        userId,
        { id, workspaceId: workspace.value, ...planned.success.request },
        SERVER_AUTOMATION_SOURCE.AGENT,
        planned.success.runsOn,
        privateManagerId,
      ).pipe(Effect.result);

      if (Result.isFailure(written)) return createRefused(written.failure, made.scope);

      if (written.success.automation.workspaceId !== workspace.value) {
        return agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNAVAILABLE);
      }

      return savedAutomation(written.success.automation, true, written.success.slackChannels);
    }),
  );
}

function runCreateOrProposeAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) {
  const propose = readProposeAsked(input);

  if (Result.isFailure(propose)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_PROPOSE));
  }

  if (propose.success.propose !== true) return runCreateAutomation(call, input);
  const proposer = callerAgent(call.caller);

  if (proposer !== undefined && onPrivateSide(proposer)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.PRIVATE_PROPOSE));
  }

  const asked = createAskedOf(input);

  if (Result.isFailure(asked)) return Effect.succeed(asked.failure);
  const made = asked.success;

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(call.caller);
      const planned = yield* automationPlanned(call, made, workspace.value, userId);

      if (Result.isFailure(planned)) return agentToolRejected(planned.failure);
      const { request, runsOn } = planned.success;

      const checked = yield* checkedAutomationCreate(userId, {
        workspaceId: workspace.value,
        ...request,
      }).pipe(Effect.result);

      if (Result.isFailure(checked)) return createRefused(checked.failure, made.scope);

      return yield* proposalCardPosted(call, sandbox, {
        subject: calledId(userId, call.clientKey),
        name: request.name,
        detail: automationTriggerText(
          request.trigger,
          request.repositories,
          yield* Clock.currentTimeMillis,
        ),
        proposal: { kind: SETUP_PROPOSAL_KIND.AUTOMATION, request, runsOn },
      });
    }),
  );
}

function runUpdateAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AutomationToolServices> {
  const flags = githubFlagsRefused(input);

  if (flags !== undefined) return Effect.succeed(flags);
  const asked = readUpdateAsked(input);
  const choice = Result.isSuccess(asked) ? namedChoice(asked.success) : null;

  if (Result.isFailure(asked) || choice === null) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_UPDATE));
  }

  const {
    automationId,
    model: _model,
    effort: _effort,
    agentId,
    prompt,
    disabledServers,
    runsOn,
    ...rest
  } = asked.success;

  const servers = serversRefused(input);

  if (servers !== undefined) return Effect.succeed(servers);

  const changesAction =
    prompt !== undefined || choice !== undefined || disabledServers !== undefined;

  if (
    !changesAction &&
    agentId === undefined &&
    runsOn === undefined &&
    Object.keys(rest).length === 0
  ) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_UPDATE));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(call.caller);

      const found = yield* writableAutomation(
        userId,
        workspace.value,
        automationId,
        callerAgent(call.caller),
      );

      if (Result.isFailure(found)) return agentToolRejected(found.failure);
      const standing = found.success;

      if (rest.trigger !== undefined) {
        const schedule = yield* scheduleRefused(rest.trigger);

        if (schedule !== undefined) return agentToolRejected(schedule);
        const integration = yield* integrationRefused(workspace.value, rest.trigger);

        if (integration !== undefined) return agentToolRejected(integration);
      }

      const model = yield* choiceRefused(userId, workspace.value, choice, "Not changed");

      if (model !== undefined) return agentToolRejected(model);

      if (runsOn !== undefined && standing.userId !== userId) {
        return agentToolRejected(
          "Not changed: only an automation's creator can change the machine its runs start on.",
        );
      }

      const machine =
        runsOn === undefined
          ? undefined
          : yield* runsOnOfAutomation(standing.userId, runsOn, "Not changed");

      if (machine !== undefined && Result.isFailure(machine)) {
        return agentToolRejected(machine.failure);
      }

      const landing = yield* landingNamed(
        userId,
        workspace.value,
        agentId,
        callerAgent(call.caller),
      );

      if (Result.isFailure(landing)) return agentToolRejected(landing.failure);

      const action: AutomationAction | undefined = changesAction
        ? {
            ...standing.action,
            ...(prompt === undefined ? undefined : { prompt }),
            ...(choice === undefined ? undefined : { choice }),
            ...(disabledServers === undefined ? undefined : { disabledServers }),
          }
        : undefined;

      const written = yield* changeAutomationAs(
        userId,
        standing,
        {
          ...rest,
          ...(action === undefined ? undefined : { action }),
          ...(landing.success === undefined ? undefined : { target: landing.success.target }),
        },
        SERVER_AUTOMATION_SOURCE.AGENT,
        machine?.success,
      ).pipe(Effect.result);

      if (Result.isFailure(written)) {
        const refusal = written.failure;

        if (
          refusal.error === HOSTED_API_ERROR.INVALID_REQUEST &&
          rest.scope === AUTOMATION_SCOPE.WORKSPACE
        ) {
          return agentToolRejected(AUTOMATION_TOOL_REFUSAL.WORKSPACE_SCOPE);
        }

        return agentToolRejected(refusalWords(refusal));
      }

      return savedAutomation(written.success.automation, false, written.success.slackChannels);
    }),
  );
}

function enabledOnCreate(input: UnparsedWireValue): boolean {
  return isRecord(input) && input.enabled !== undefined;
}

function proposedChange(input: UnparsedWireValue): boolean {
  return isRecord(input) && input.propose === true;
}

export function runSaveAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AutomationToolServices> {
  const asked = readSaveAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_ID));
  }

  if (asked.success.automationId !== undefined) return runUpdateAutomation(call, input);

  if (enabledOnCreate(input)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.ENABLED_CREATE));
  }

  return runCreateAutomation(call, input);
}

export function runSaveOrProposeAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) {
  const asked = readSaveAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_ID));
  }

  if (asked.success.automationId !== undefined) {
    return proposedChange(input)
      ? Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.PROPOSE_CHANGE))
      : runUpdateAutomation(call, input);
  }

  if (enabledOnCreate(input)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.ENABLED_CREATE));
  }

  return runCreateOrProposeAutomation(call, input, sandbox);
}

export function runDeleteAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AutomationToolServices> {
  const asked = readDeleteAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_ID));
  }

  const { automationId } = asked.success;

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(call.caller);

      const found = yield* writableAutomation(
        userId,
        workspace.value,
        automationId,
        callerAgent(call.caller),
      );

      if (Result.isFailure(found)) return agentToolRejected(found.failure);

      const deleted = yield* removeAutomationAs(
        userId,
        found.success,
        SERVER_AUTOMATION_SOURCE.AGENT,
      ).pipe(
        Effect.as({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          automation: { id: found.success.id, name: found.success.name },
        }),
        Effect.result,
      );

      return Result.isSuccess(deleted)
        ? deleted.success
        : agentToolRejected(refusalWords(deleted.failure));
    }),
  );
}

const linkRunToCaller = (call: AgentCall, runId: string) => {
  const caller = callerAgent(call.caller);

  if (caller === undefined) return Effect.void;

  return Effect.flatMap(causeCarriedBy(caller), (cause) =>
    linkCause({ kind: ORIGIN_SUBJECT.RUN, runId }, inheritedAll(cause)),
  );
};

export function runRunAutomation(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AutomationToolServices> {
  const asked = readRunAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_ID));
  }

  const { automationId } = asked.success;
  const { agentSessionsAs } = call;

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(call.caller);

      const found = yield* writableAutomation(
        userId,
        workspace.value,
        automationId,
        callerAgent(call.caller),
      );

      if (Result.isFailure(found)) return agentToolRejected(found.failure);

      const ran = yield* runAutomationNowAs(
        userId,
        found.success,
        calledId(userId, call.clientKey),
        (account) => Effect.succeed(agentSessionsAs(account)),
        (runId) => linkRunToCaller(call, runId),
      ).pipe(Effect.result);

      if (Result.isFailure(ran)) return agentToolRejected(refusalWords(ran.failure));

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        automation: { id: found.success.id, name: found.success.name },
        run: runReading(ran.success.run),
        alreadyRan: !ran.success.made,
      };
    }),
  );
}
