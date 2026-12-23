import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readMemberPreferences } from "@repo/database/models/account-store";
import {
  type Agent,
  type AgentLatestTurn,
  continuationsOf,
  type LineSent,
  lineSendersOf,
  type NativeRoute,
  nativeRouteOfReached,
  RUNNING_TURN_STATUSES,
  readAgent,
  readAgentByKey,
  taskNamesOf,
} from "@repo/database/models/agent-store";
import { currentAutomationRun } from "@repo/database/models/automation-store";
import { type Device, devicesSeenSince } from "@repo/database/models/device-store";
import {
  listMessagesBefore,
  listMessagesFrom,
  messageSeqOf,
  newestJournalsOfReached,
  type StoredMessageRecord,
  turnStoppedUnderReached,
} from "@repo/database/models/message-reads";
import { lockTasksForBlocks } from "@repo/database/models/task-block-store";
import { readPageById } from "@repo/database/models/task-pages";
import { listTaskSections, writeTaskSections } from "@repo/database/models/task-section-store";
import {
  listTasks,
  readTask,
  readTaskHeader,
  readTaskWorkspace,
  type StoredTask,
  setTaskParent,
  type TaskChanges,
} from "@repo/database/models/task-store";
import { isWorkspaceMember, readAccountNames } from "@repo/database/models/workspace-store";
import type { ConversationTarget, StoreWriter } from "@repo/database/models/writer";
import type { StoredArchive } from "@repo/database/schemas/agent";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
  agentPermissionModeSchema,
} from "@repo/features/agent-approval-wire";
import { CONTINUED_ARCHIVE_REASON } from "@repo/features/agent-continue-model";
import { folderFallbackWords } from "@repo/features/agent-notice-words";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { START_NOTE_HEADING } from "@repo/features/agent-replay";
import {
  harnessNameOf,
  noticeHarnessOf,
  runtimeChoiceRefusalWords,
  runtimeModels,
  usageLimitAgentOf,
} from "@repo/features/agent-runtime-models";
import { modesOf, runtimeTakesMode } from "@repo/features/agent-runtime-modes";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentPullRequest,
  type AgentPullRequestAnswer,
  type AgentRunsOnRequest,
  type AgentStartFrom,
  type AgentStatus,
  agentRunsOnRequestSchema,
  CONTEXT_WINDOW,
  contextWindowSchema,
  disabledServersSchema,
  LOCAL_AGENT_REFUSAL,
  type LocalAgentRefusal,
  MAC_PRESENCE,
  MANAGER_ROLE,
  managerInstructionsSchema,
  type RefusedDevice,
  startBranchSchema,
} from "@repo/features/agent-wire";
import { redactCredentialsKeepingPaths } from "@repo/features/credential-redaction";
import {
  DEVICE_VMS_UNAVAILABLE_WHY,
  deviceAgentRegisterRequestSchema,
} from "@repo/features/device-agent-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import { mentionMarkdownLink } from "@repo/features/link-grammar";
import { cleanMachineName, machineName } from "@repo/features/machine-name";
import { type ManagerFace, managerFacePickSchema } from "@repo/features/manager-face";
import { resolvedManagerInstructions } from "@repo/features/manager-templates";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { contextWindowsOf, windowOf } from "@repo/features/model-effort";
import { agentName, modelLabel, providerOf } from "@repo/features/model-label";
import {
  type ContextWindows,
  type ModelChoice,
  type ModelProvider,
  modelChoiceSchema,
  pickableMacs,
  type TeammateMac,
} from "@repo/features/models-wire";
import { PAGE_OWNER, READ_PAGE_VERSION } from "@repo/features/page-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { PROVIDER_KEY_KIND, type ProviderKeyKind } from "@repo/features/provider-key-wire";
import { taskHoldsEachWord, taskSearchWordsOf } from "@repo/features/task-search";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import {
  TASK_BOUNDS,
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskSummary,
  taskPrioritySchema,
  taskStatusSchema,
} from "@repo/features/task-wire";
import { usageLimitTitle } from "@repo/features/usage-limit-words";
import { taskKey } from "@repo/features/workspace-key";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { SANDBOX_CAPABILITY, type SandboxRegistry } from "@repo/sandbox";
import { APP_SETTING_DEFAULTS } from "@repo/settings";
import { cutText } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import {
  USAGE_LIMIT_PART,
  type UsageLimitNotice,
  UsageLimitNoticeSchema,
} from "@repo/wire/ui-messages";
import { wellFormedSoFar } from "@repo/wire/well-formed";
import { isTextUIPart } from "ai";
import { Clock, Data, Effect, Option, Predicate, Result, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SqlClient } from "effect/sql";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  isRecord,
  isStoredToolPart,
  MESSAGE_ROLE,
  type StoredUIMessage,
  TURN_STATUS,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import type { GitHubApp } from "../github/github-app.js";
import { ownAgentWorkspace } from "../github/workspace-repository.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { logStoreFailure, logStoreFailureAmong } from "../http/store-failure.js";
import {
  ModelCatalog,
  ModelChoiceRefused,
  type OfferedModel,
  validateModelChoice,
} from "../providers/model-catalog.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";
import { taskChangeAsked, taskChangeSettled, taskChangeWritten } from "../tasks/task-change.js";
import { followerReadingsOf } from "../tasks/task-following.js";
import {
  agentChoiceWritten,
  archivedAgent,
  CHOICE_ROUTE,
  ChoiceOffHarness,
  ChoiceRefused,
  changedAgent,
  choiceRouteOf,
} from "./agent-change.js";
import {
  answerableAgents,
  answerableTaskIds,
  answerReachOf,
  PUBLIC_READ_ONLY,
  privateToAnother,
  taskWriteRefusal,
  writesAgent,
} from "./answer-reach.js";
import { queueOnPage } from "./coder-host/agent-queue-page.js";
import {
  macOffers,
  modelPayerKinds,
  teammateMacOffers,
} from "./coder-host/agent-runtime-choice.js";
import {
  forwardedImageRefusalWords,
  forwardedImages,
  forwardedImagesInput,
  type ImageForwarder,
} from "./coder-host/forwarded-images.js";
import { causeOfCall } from "./coder-host/from-message.js";
import { ownsOf, REUSE_FIRST_WORDS } from "./coder-host/manager-match.js";
import { permissionModeOf } from "./coder-host/permission-mode.js";
import { agentPublishedUnwritten } from "./coder-host/published.js";
import { callEntry, lineWords, senderName } from "./coder-host/replay.js";
import type { SummaryModelOf } from "./coder-host/replay-summary.js";
import {
  accountModelChoices,
  accountModelPayers,
  placeOfAgent,
  type StartWhere,
  startAgent,
} from "./coder-host/start.js";
import { startedByNote } from "./coder-host/starter-note.js";
import {
  agentFailureOf,
  startedBlank,
  statusClockEdge,
  statusOfStanding,
} from "./coder-host/status.js";
import {
  standingsReached,
  stoppedAgent,
  standingsOf as turnStandingsOf,
} from "./coder-host/stop.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { sandboxLacks } from "./machine/in-sandbox.js";
import { deploymentSandboxDeletes } from "./session-sandboxes.js";
import type { AgentSessions } from "./sessions/agent-sessions.js";
import {
  assigneeIdOf,
  assigneeMentionOf,
  TASK_ASSIGNEE_INPUT,
  taskAssigneeWrittenSchema,
} from "./task-assignee.js";
import {
  BLOCKED_BY_INPUT,
  BLOCKS_INPUT,
  blockChangesNamed,
  blockWritesAsked,
  taskBlockReadingsNow,
  tasksOfWrites,
  writeTaskBlocks,
} from "./task-block-changes.js";
import {
  answerableManagers,
  managerIdOf,
  managerMentionOf,
  TASK_MANAGER_INPUT,
} from "./task-manager.js";
import { TASK_REF_INPUT, TASK_REF_WORDS, taskIdOfInput } from "./task-ref.js";
import {
  AGENT_LIST_FILTER_REFUSAL,
  AGENT_LIST_INPUT,
  type AgentTask,
  type AgentTaskReading,
  agentTaskOf,
  COMPLETED_STATUS_WORDS,
  listedFilter,
  WORKSPACE_AGENTS_LIST_LIMIT,
  workspaceAgent,
  workspaceAgentsOf,
} from "./workspace-agents.js";
import { workspaceNamingOf } from "./written-mentions.js";

export const TASKS_LIST_LIMIT = 50;

export const AGENT_TOOL_BOUNDS = {
  MAX_PAGE_ENTRIES: 200,
  PAGE_CHARS: 16_000,
  AGENT_ENTRY_CHARS: 4_000,
  PAGE_ROWS: 20,
  ACTIVITY_CHARS: 160,
  QUEUED_CHARS: 160,
} as const;

export const AGENT_TOOL_REFUSAL = {
  UNREADABLE: `Not run: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered.`,
  UNREADABLE_PAGE:
    `Not run: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered, and at most one ` +
    "place, before or after, as a page answered it.",
  UNREADABLE_TRANSCRIPT:
    "Not run: a message of that agent's transcript on this page could not be read, so the " +
    "page would leave it out.",
  UNREADABLE_TASKS:
    "Not run: narrow the tasks by words of their name, by a repository as owner/name, by a " +
    "manager as a Manager's id or mention link or null, by a status " +
    `(${Object.values(TASK_STATUS).join(", ")}), and by an assignee as a member's mention link ` +
    "or null, and page them by an offset of 0 or more.",
  NO_AGENT: `Not run: no agent of your workspace has that id; ${AGENT_TOOL.LIST_AGENTS} names them.`,
  NO_WORKSPACE:
    "Not run: your workspace could not be read for you, so no agent is reached from here.",
  STORE: "Not run: the agents could not be read just now. The call may be made again.",
} as const;

export const TASK_PRIORITY_WORDS =
  "How much the task matters; none for a task no one has weighed yet.";

const NOT_NAMES = "never a commit-style line, a pull request title, or a ticket key";

export const NAME_WORDS = {
  TASK: `2–4 plain words that make sense on their own, such as "Mail unread dots", ${NOT_NAMES}`,
  AGENT: `2–4 plain words saying what it works on, such as "Mail unread dots", never only its role, and ${NOT_NAMES}`,
} as const;

export const UPDATE_TASK_REFUSAL = {
  UNREADABLE:
    `Not run: name the task by the id ${AGENT_TOOL.LIST_TASKS} or ${AGENT_TOOL.LIST_AGENTS} answered ` +
    `or by its key, and at least one change: a name of at most ${TASK_BOUNDS.MAX_NAME_CHARS} characters, a ` +
    "repository as owner/name or null, pinned, a sectionId or null, a status " +
    `(${Object.values(TASK_STATUS).join(", ")}), a priority ` +
    `(${Object.values(TASK_PRIORITY).join(", ")}), an assignee as a member's mention link or ` +
    "null, a manager as a Manager's agent mention link or null, a parentTaskId or null, or " +
    "tasks to add to or take away from its blockedBy or blocks.",
  NO_TASK:
    "Not run: no task of your workspace has that id, so it is none you can change; " +
    `${AGENT_TOOL.LIST_TASKS} names them.`,
  NOT_MEMBER:
    "Not run: that assignee is no member of the task's workspace, or names no person; name a " +
    `member by the mention link ${AGENT_TOOL.LIST_TASKS} hands you, or null for no one.`,
  NOT_MANAGER:
    "Not run: that manager is no unarchived Manager of the task's workspace, or names no agent; " +
    `name a Manager by its id or agent mention link as ${AGENT_TOOL.LIST_AGENTS} or ` +
    `${AGENT_TOOL.LIST_TASKS} hands you, or null for none.`,
  NOT_MEMBER_OR_MANAGER:
    "Not run: that assignee is no member of the task's workspace, or that manager is no " +
    "unarchived Manager of it; name each by the mention link the reads hand you, or null for " +
    "none.",
  NOT_REACHABLE:
    "Not run: the GitHub installation connected to the workspace does not reach that " +
    "repository; name one it reaches, or null for none.",
  GITHUB_UNANSWERED:
    "Not run: GitHub did not answer whether the workspace reaches that repository. The call " +
    "may be made again.",
  TREE_REPOSITORY:
    "Not run: a task with a parent or with children works in its tree's repository, so it " +
    "cannot be given another; leave the repository as it is.",
  NO_SECTION:
    "Not run: the developer you work for keeps no section of this workspace under that id; " +
    `${AGENT_TOOL.LIST_TASKS} names the sections.`,
  NO_PARENT:
    "Not run: no task of your workspace has that id to be its parent; " +
    `${AGENT_TOOL.LIST_TASKS} names them, or null takes it out from under its parent.`,
  PARENT_REPOSITORY:
    "Not run: a child task always works in its parent's repository, so a task cannot be put " +
    "under a parent working in another; leave the parent as it is.",
  PARENT_CYCLE:
    "Not run: that parent is the task itself or one of its sub-tasks, under which the task " +
    "would descend from itself; take that task out from under this one first.",
  ARCHIVED:
    `Not run: ${AGENT_TOOL.UPDATE_TASK} takes no archived; a task is never archived. Move it with status ` +
    `(${Object.values(TASK_STATUS).join(", ")}), and archive or bring back its agents with ` +
    `${AGENT_TOOL.ARCHIVE_AGENT} or ${AGENT_TOOL.UNARCHIVE_AGENT}, each by its agentId.`,
} as const;

const UPDATE_TASK_ID = { opening: "Not run", field: "taskId" } as const;
const UPDATE_TASK_PARENT = { opening: "Not run", field: "parentTaskId" } as const;

export const STOP_AGENT_REFUSAL = {
  UNREADABLE: `Not run: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered.`,
  SELF: "Not stopped: that id is your own, and an agent does not stop itself; end your turn by finishing it.",
  UNAVAILABLE:
    "Not stopped: the service could not reach that agent's session just now. The call may be made again.",
  NATIVE_NOT_HERE:
    "Not stopped: that agent runs on Claude Code or Codex, which cannot be reached from here yet; a member stops it from the agent's own tab.",
} as const;

export const READ_PAGE_CHARS = 40_000;

export const READ_PAGE_REFUSAL = {
  UNREADABLE: `Not read: name the page by its id in pageId, and the version to read in version: a whole number from 1, or "${READ_PAGE_VERSION.NEWEST}" for the newest; offset, where given, is a whole number from 0.`,
  NO_PAGE: "Not read: no page of your workspace has that id, or that page has no such version.",
} as const;

const IN_THE_CLOUD_WORDS = JSON.stringify({ machine: AGENT_MACHINE.VERCEL });

const START_FROM_MODE = {
  CONTINUE: "continue",
  FORK: "fork",
} as const;

const START_BRANCH_MISSING_WORDS =
  "And name the branch of its repository to clone the agent's checkout at as branch, such as " +
  "the repository's default branch, which `gh api repos/<owner>/<name> --jq .default_branch` " +
  "answers; every start on a task with a repository names it but one with from.";

export const START_AGENT_REFUSAL = {
  UNREADABLE:
    "Not started: give a prompt as text of at most " +
    `${AGENT_BOUNDS.MAX_START_WORDS_CHARS} characters, or none to start on the description, a note ` +
    `bounded the same or none, a title of at most ${AGENT_BOUNDS.MAX_TITLE_CHARS} ` +
    "characters or none, a branch as one git branch name, a model with its effort, " +
    `both or neither, a taskId, a permissionMode of ${Object.values(AGENT_PERMISSION_MODE).join(", ")}, runsOn as ` +
    `${IN_THE_CLOUD_WORDS} or a device of the member's by its name or its id, and images as ` +
    `at most ${AGENT_BOUNDS.MAX_ATTACHMENTS} attachment ids or none.`,
  NO_RUNS_ON:
    `Not started: name where the agent runs as runsOn: ${IN_THE_CLOUD_WORDS} for the cloud, or one ` +
    `of the member's own devices as ${AGENT_TOOL.LIST_MACHINES} lists it, with the runsOn to pass. ` +
    "Only a start with from may leave it out, to run where the agent it starts from runs.",
  NO_PERMISSION_MODE:
    `Not started: name the agent's permissionMode: ${AGENT_PERMISSION_MODE.FULL_ACCESS} to run ` +
    `every tool call unasked, ${AGENT_PERMISSION_MODE.ASK} to ask a member before a file edit ` +
    `or a shell command, or ${AGENT_PERMISSION_MODE.AUTO} to leave each to the harness's own ` +
    "review. Every start names it, one with from included.",
  FROM_UNREADABLE:
    "Not started: give from as " +
    `${JSON.stringify({ agentId: "<id>", mode: START_FROM_MODE.CONTINUE })} to continue that agent, ` +
    "which stops it, or as " +
    `${JSON.stringify({ agentId: "<id>", mode: START_FROM_MODE.FORK, messageId: "<id>" })} to fork ` +
    `it at one of its messages, which ${AGENT_TOOL.READ_AGENT} names, while it goes on.`,
  NO_TASK:
    "Not started: name the task to start the agent on as taskId: your own is the taskId in your " +
    `instructions' own values, another the id ${AGENT_TOOL.LIST_TASKS} answered, and with from the ` +
    "task of the agent it starts from.",
  NO_TASK_NOR_BRANCH:
    "Not started: name the task to start the agent on as taskId: your own is the taskId in your " +
    `instructions' own values, another the id ${AGENT_TOOL.LIST_TASKS} answered, and with from the ` +
    `task of the agent it starts from. ${START_BRANCH_MISSING_WORDS}`,
  BRANCH_NO_REPOSITORY:
    "Not started: the task works in no repository, so there is no branch to clone; leave branch " +
    `out, or give the task a repository with ${AGENT_TOOL.UPDATE_TASK} first.`,
  NO_OWN_TASK:
    "Not started: you work on no task, so name the task to start the agent on by its taskId; " +
    `${AGENT_TOOL.CREATE_TASK} makes one, and ${AGENT_TOOL.LIST_TASKS} names those that stand.`,
  NO_OWN_TASK_NOR_BRANCH:
    "Not started: you work on no task, so name the task to start the agent on by its taskId; " +
    `${AGENT_TOOL.CREATE_TASK} makes one, and ${AGENT_TOOL.LIST_TASKS} names those that stand. ` +
    START_BRANCH_MISSING_WORDS,
  CALLER_PLACE_GONE:
    "Not started: the device or machine you run on is gone, so there is no place of yours to " +
    `run it; name runsOn: ${IN_THE_CLOUD_WORDS} for the cloud, or a device or machine as ` +
    `${AGENT_TOOL.LIST_MACHINES} lists it, with the runsOn to pass.`,
  NEW_TASK:
    `Not started: start_agent takes no newTask; make the task with ${AGENT_TOOL.CREATE_TASK}, then ` +
    "start the agent on it by its taskId.",
  TASK_KEY: "Not started: start_agent takes no task; pass what the agent should do as prompt.",
  NO_SUCH_TASK: `Not started: no task of your workspace has that id; ${AGENT_TOOL.LIST_TASKS} names them.`,
  NO_BRANCH:
    "Not started: the task's repository has no such branch on GitHub. Push it first, or name a " +
    "branch that exists there, such as the repository's default branch or the head branch of " +
    "the pull request to build on.",
  GITHUB_UNANSWERED:
    "Not started: GitHub did not answer whether the branch exists. The call may be made again.",
  NOT_REACHABLE:
    "Not started: the GitHub installation connected to the workspace does not reach the repository the agent would work in.",
  UNAVAILABLE:
    "Not started: the service could not start an agent just now. The call may be made again.",
  PLAN_SIGNED_OUT:
    "Not started: the plan that would pay for it is signed out; its starter signs in again in Settings.",
  PLAN_UNREACHABLE:
    "Not started: the plan's provider did not answer; start it again in a minute or two.",
  PLAN_LIMIT_REACHED:
    "Not started: the plan that would pay for it has reached its usage limit; start it after the limit resets, or its starter chooses the API key in Settings.",
  PLAN_INELIGIBLE:
    "Not started: the plan's provider said the account is not eligible to run it; its starter chooses the API key in Settings.",
  CREDENTIAL_MISSING: `Not started: no subscription or API key of its starter's pays for that model, and ${PRODUCT_NAME}'s key pays for no agent; its starter connects one in Settings › Agents, or start it on a model whose provider is connected.`,
  API_KEY_UNREADABLE:
    "Not started: the API key that would pay for it is saved but cannot be read here; its starter saves it again in Settings › Agents.",
  BILLING_REQUIRED: `Not started: the workspace has used its free cloud usage for the month and has no billing set up, or its last payment failed; an owner or admin sets up or manages billing in Settings › Billing, or start it on a member's Mac.`,
  DEVICE_REMOVED: `Not started: the machine it would run on was removed. Start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}, or ask the member to add the machine again.`,
  NO_DEVICES: `Not started: the member has no device registered to run agents on. Start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}, or ask the member to add a machine in Settings › Your machines.`,
  NO_SOURCE:
    "Not started: no agent of your workspace has that id to start from; " +
    `${AGENT_TOOL.LIST_AGENTS} names them.`,
  SOURCE_OTHER_TASK:
    "Not started: that agent works on another task than the taskId named; name the task it " +
    `works on, as ${AGENT_TOOL.LIST_AGENTS} answers it, as taskId.`,
  FROM_WITH_PROMPT:
    "Not started: an agent started from another is handed that agent's brief, transcript, and " +
    "work on that agent's own task, so it takes no prompt, no branch, and no new task; put what it " +
    "should hear beyond them in the note.",
  NO_MESSAGE:
    "Not started: that messageId is none of that agent's own messages; " +
    `${AGENT_TOOL.READ_AGENT} names each entry's messageId. Pass mode ${START_FROM_MODE.CONTINUE} ` +
    "to continue it instead.",
  SELF_CONTINUE:
    "Not started: an agent does not continue itself, since you are still here to go on; to try " +
    `another direction from one of your own messages, fork yourself with mode ${START_FROM_MODE.FORK} ` +
    "at its messageId.",
  STARTER_CONTINUE:
    "Not started: you can't continue an agent that started you, directly or through the agents " +
    "between you, since your reports would still go to the agent the continue stops; tell its " +
    "starter, or ask a member to continue it.",
  SOURCE_IN_HOST_VM:
    "Not started: continuing or forking an agent that runs in a VM on a Mac isn't available yet.",
  SOURCE_RUNNING:
    "Not started: that agent is still starting or working, and a continue would take over work " +
    "it is still doing. Wait until it ends, message it, or fork it at a messageId to try another " +
    "direction beside it. Where it went quiet and should go on in a new agent, its session dead " +
    `while it still reads running among them, stop it with ${AGENT_TOOL.STOP_AGENT} and call again.`,
} as const;

export const LIST_MODELS_REFUSAL = {
  UNAVAILABLE: "Not listed: the models could not be read just now. The call may be made again.",
  UNREADABLE: `Not listed: name an agent, if any, by the id ${AGENT_TOOL.LIST_AGENTS} answered.`,
} as const;

const START_REFUSAL_WORDS: ReadonlyMap<string, string> = new Map([
  [HOSTED_API_ERROR.NO_REPOSITORY, START_AGENT_REFUSAL.BRANCH_NO_REPOSITORY],
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND, START_AGENT_REFUSAL.NO_BRANCH],
  [HOSTED_API_ERROR.GITHUB_UNANSWERED, START_AGENT_REFUSAL.GITHUB_UNANSWERED],
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE, START_AGENT_REFUSAL.NOT_REACHABLE],
  [HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT, START_AGENT_REFUSAL.PLAN_SIGNED_OUT],
  [HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE, START_AGENT_REFUSAL.PLAN_UNREACHABLE],
  [HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED, START_AGENT_REFUSAL.PLAN_LIMIT_REACHED],
  [HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE, START_AGENT_REFUSAL.PLAN_INELIGIBLE],
  [HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING, START_AGENT_REFUSAL.CREDENTIAL_MISSING],
  [HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE, START_AGENT_REFUSAL.API_KEY_UNREADABLE],
  [HOSTED_API_ERROR.DEVICE_REMOVED, START_AGENT_REFUSAL.DEVICE_REMOVED],
  [HOSTED_API_ERROR.BILLING_REQUIRED, START_AGENT_REFUSAL.BILLING_REQUIRED],
]);

const LOCAL_AGENT_REFUSAL_WORDS = {
  [LOCAL_AGENT_REFUSAL.MAC_AWAY]: `Not started: the device it would run on is offline, so it cannot take an agent (its vespin-host is not connected). Try again once it is back, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.CODEX]: `Not started: the device it would run on has no Codex set up yet, so it cannot run this model. Start on a Claude model, or in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.CURSOR]: `Not started: the device it would run on has no Cursor set up: Cursor runs only on a Mac whose host is up to date. Start on another model, or in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.NO_HARNESS]: `Not started: the device it would run on cannot run this model. Start on another model, or in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.PREPARING]: `Not started: the device it would run on is still getting ready for local agents, downloading Claude Code, Codex, and GitHub's CLI. Try again in a few minutes, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.SETUP_FAILED]: `Not started: the device it would run on couldn't set up local agents, since its download of Claude Code, Codex, or GitHub's CLI failed. It tries again by itself, so try again in a few minutes, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN]: `Not started: the device it would run on has a vespin-host too old to work in a repository on its own GitHub sign-in. Ask the member to update that host, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.PERMISSION_MODES]: `Not started: the agent's permission mode asks before it acts, and the device it would run on has a vespin-host too old to ask, which would run it with full access. Ask the member to update ${PRODUCT_NAME} on that machine, or to switch the agent to Full access.`,
  [LOCAL_AGENT_REFUSAL.PAUSED]: `Not started: the device it would run on is paused, so it is never picked for a new agent. Its agents already there keep running. Ask the member to turn on Run agents here when picked in Settings › Your machines, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
  [LOCAL_AGENT_REFUSAL.VMS_UNREPORTED]: `Not started: the device it would run on has not yet reported whether it can run VMs. Try again in a moment; if it keeps saying so, ask the member to update its host, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`,
} as const satisfies Record<
  Exclude<
    LocalAgentRefusal,
    typeof LOCAL_AGENT_REFUSAL.NOT_OWNER | typeof LOCAL_AGENT_REFUSAL.VMS_UNAVAILABLE
  >,
  string
>;

function notOwnerWords(device: RefusedDevice | undefined): string {
  const where = device === undefined ? "another member's device" : device.name;
  const who = device?.owner ?? "its owner";

  return `Not started: it would run on ${where}, and ${who} cannot see where the agent would work, so it would be theirs on a task they cannot open. Ask them to join it, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`;
}

function vmsUnavailableWords(device: RefusedDevice | undefined): string {
  const where = device === undefined ? "the device it would run on" : device.name;

  const why =
    device?.vmsUnavailable === undefined
      ? ""
      : `: ${DEVICE_VMS_UNAVAILABLE_WHY[device.vmsUnavailable]}`;

  return `Not started: VMs unavailable on ${where}${why}. Start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}, or on another machine.`;
}

function listedDevice(device: Pick<Device, "id" | "name" | "lastSeenAt">, now: number): string {
  const online = device.lastSeenAt.getTime() >= now - MAC_PRESENCE.FRESH_MS;

  return `${JSON.stringify(device.name)} (deviceId ${device.id}, ${online ? "online" : "away"})`;
}

function namedMachines<M extends { readonly name: string }>(
  machines: readonly M[],
  name: string,
): readonly M[] {
  const wanted = cleanMachineName(name).toLowerCase();

  return machines.filter((machine) => cleanMachineName(machine.name).toLowerCase() === wanted);
}

function teammateMacNames(mac: TeammateMac): readonly string[] {
  const full = cleanMachineName(mac.owner?.name ?? "");

  return [
    mac.name,
    machineName(mac, [], undefined),
    ...(full === "" ? [] : [`${full}'s ${mac.name}`]),
  ];
}

function namedTeammateMacs(macs: readonly TeammateMac[], name: string): readonly TeammateMac[] {
  const wanted = cleanMachineName(name).toLowerCase();

  return macs.filter((mac) =>
    teammateMacNames(mac).some((each) => cleanMachineName(each).toLowerCase() === wanted),
  );
}

function listedTeammateMac(mac: TeammateMac): string {
  return `${JSON.stringify(machineName(mac, [], undefined))} (deviceId ${mac.deviceId})`;
}

function deviceNameRefusal(
  name: string,
  matched: number,
  devices: readonly Device[],
  teammates: readonly TeammateMac[],
  now: number,
): string {
  if (devices.length === 0 && teammates.length === 0) return START_AGENT_REFUSAL.NO_DEVICES;
  const named = JSON.stringify(name);

  const why =
    matched === 0
      ? `no device of the member's or their teammates' is named ${named}`
      : `${matched} devices are named ${named}, so name the one you mean by its owner's name, as "Ada's MacBook Pro", or its deviceId`;

  const theirs =
    devices.length === 0
      ? ""
      : ` Their devices: ${devices.map((device) => listedDevice(device, now)).join("; ")}.`;

  const teammatesListed =
    teammates.length === 0
      ? ""
      : ` Teammates' Macs: ${teammates.map(listedTeammateMac).join("; ")}.`;

  return `Not started: ${why}.${theirs}${teammatesListed} Name one by its name or its deviceId, or start it in the cloud with runsOn ${IN_THE_CLOUD_WORDS}.`;
}

export const AGENT_CALLER = {
  AGENT: "agent",
  MEMBER: "member",
} as const;

export type AgentCaller =
  | {
      readonly kind: typeof AGENT_CALLER.AGENT;
      readonly agent: Agent;
    }
  | {
      readonly kind: typeof AGENT_CALLER.MEMBER;
      readonly userId: string;
      readonly workspaceId: string;
      readonly clientId: string;
    };

export interface AgentCall {
  readonly caller: AgentCaller;
  readonly agentSessions: AgentSessions;
  readonly agentSessionsAs: (account: string) => AgentSessions;
  readonly writer: Effect.Effect<StoreWriter>;
  readonly clientKey: string;
  readonly summaryModel?: SummaryModelOf | undefined;
}

export type AgentReadCall = Pick<AgentCall, "caller">;

export type AgentToolServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | ModelCatalog
  | SandboxRegistry;

const AGENT_ID = describeWire(
  wireUuidSchema,
  `The agent's id, as ${AGENT_TOOL.LIST_AGENTS} answered it or a message from it named it.`,
);

const READ_AGENT_INPUT = Schema.Struct({ agentId: AGENT_ID });

const LIST_MODELS_INPUT = Schema.Struct({
  agentId: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      `An agent of your workspace, by the id ${AGENT_TOOL.LIST_AGENTS} answered, to list what it ` +
        `may move to with ${AGENT_TOOL.UPDATE_AGENT}; leave it out for what a start takes.`,
    ),
  ),
});

const readListModelsAsked = Schema.decodeUnknownResult(LIST_MODELS_INPUT);

const TRANSCRIPT_FROM = {
  END: "end",
  START: "start",
} as const;

const TRANSCRIPT_PLACE = Schema.Struct({
  seq: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  entry: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

type TranscriptPlace = typeof TRANSCRIPT_PLACE.Type;

const CODER_READ_AGENT_INPUT = Schema.Struct({
  agentId: AGENT_ID,
  from: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(TRANSCRIPT_FROM)),
      `Where to read its transcript from where neither before nor after is given: ` +
        `${TRANSCRIPT_FROM.END}, the default, for its newest page, or ${TRANSCRIPT_FROM.START} ` +
        "for its first, from the message it was started with.",
    ),
  ),
  before: Schema.optionalKey(
    describeWire(
      TRANSCRIPT_PLACE,
      "The older place a page answered, to read the page of entries before it.",
    ),
  ),
  after: Schema.optionalKey(
    describeWire(
      TRANSCRIPT_PLACE,
      "The newer place a page answered, to read the page of entries after it.",
    ),
  ),
  entries: Schema.optionalKey(
    describeWire(
      Schema.Int.check(
        Schema.isBetween({ minimum: 1, maximum: AGENT_TOOL_BOUNDS.MAX_PAGE_ENTRIES }),
      ),
      "At most how many entries of its transcript the page holds, such as 1 for what it last " +
        `said or did; as many as fit in ${AGENT_TOOL_BOUNDS.PAGE_CHARS} characters when left out.`,
    ),
  ),
  includeInstructions: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "When true, include a Manager's resolved standing instructions as agent.instructions " +
        "(omitted by default and for coding agents).",
    ),
  ),
});

const START_PROMPT = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(AGENT_BOUNDS.MAX_START_WORDS_CHARS),
);

const START_TITLE = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS),
);

export const START_BRANCH = startBranchSchema;

const DEVICE_BY_NAME = Schema.Struct({
  machine: Schema.Literal(AGENT_MACHINE.DEVICE),
  device: deviceAgentRegisterRequestSchema.fields.name,
});

export const AUTOMATION_RUNS_ON = Schema.Union([
  ...agentRunsOnRequestSchema.members,
  DEVICE_BY_NAME,
]);

const START_RUNS_ON = Schema.Union([...agentRunsOnRequestSchema.members, DEVICE_BY_NAME]);

const START_FROM_AGENT_ID = describeWire(
  wireUuidSchema,
  `The agent to start from, by the id ${AGENT_TOOL.LIST_AGENTS} answered.`,
);

const START_FROM = Schema.Union([
  Schema.Struct({
    agentId: START_FROM_AGENT_ID,
    mode: describeWire(
      Schema.Literal(START_FROM_MODE.CONTINUE),
      "Continue the agent from where it stands: it must have ended, and it is archived, unless it " +
        "ran in a device's folder.",
    ),
  }),
  Schema.Struct({
    agentId: START_FROM_AGENT_ID,
    mode: describeWire(
      Schema.Literal(START_FROM_MODE.FORK),
      "Fork the agent at messageId: it goes on beside the new one.",
    ),
    messageId: describeWire(
      wireUuidSchema,
      `One of that agent's messages, by the messageId ${AGENT_TOOL.READ_AGENT} names on ` +
        "an entry of its transcript, to fork it there.",
    ),
  }),
]);

const START_WORDS = {
  prompt:
    "What the agent should do, typed to it as its first message; the developer's words where " +
    "they named the job. Leave it out to start the agent on the task's description itself.",
  note:
    "Everything else the agent should hear as it starts (what to start with, what to watch out " +
    "for, what to leave alone), handed to it after the description or the prompt in the same first " +
    "message; leave it out where there is nothing beyond the description.",
} as const;

const START_RUNS_ON_WORDS =
  `Where the agent runs: ${IN_THE_CLOUD_WORDS} for the cloud, ` +
  `${JSON.stringify({ machine: AGENT_MACHINE.DEVICE, device: "<name>" })} for one of the ` +
  "member's own devices (a Mac or a host) by its name, or a teammate's Mac by its name or " +
  `its owner's, as "Ada's MacBook Pro", or ` +
  `${JSON.stringify({ machine: AGENT_MACHINE.DEVICE, deviceId: "<id>" })} by its id; it ` +
  "must be online, and a name matching none of those devices, or several, is refused with " +
  "them listed. An agent started on a teammate's Mac is theirs. " +
  `${AGENT_TOOL.LIST_MACHINES} lists each place with the runsOn to pass. `;

const START_MODE_WORDS =
  `How the agent's tool calls are answered: ${AGENT_PERMISSION_MODE.FULL_ACCESS} runs every ` +
  `one unasked, ${AGENT_PERMISSION_MODE.ASK} asks a member before a file edit or a shell ` +
  `command, and ${AGENT_PERMISSION_MODE.AUTO} leaves each to the harness's own review, ` +
  "which asks where it cannot decide. A Cursor model takes " +
  `${AGENT_PERMISSION_MODE.AUTO} or ${AGENT_PERMISSION_MODE.FULL_ACCESS}, and another mode ` +
  "on it is refused. ";

const START_MODEL_WORDS =
  "The model to run on, by its catalog id (such as anthropic/claude-opus-5.6), as " +
  `${AGENT_TOOL.LIST_MODELS} lists it. `;

const START_CHOICE_FIELDS = {
  inherited: {
    model: Schema.optionalKey(
      describeWire(
        modelChoiceSchema.fields.model,
        START_MODEL_WORDS +
          "Leave it and effort out to run on the member's default model and effort (as a " +
          "Manager) or your own (as a coding agent), or with from on the model of the agent " +
          "it starts from.",
      ),
    ),
    effort: Schema.optionalKey(
      describeWire(
        modelChoiceSchema.fields.effort,
        "The reasoning effort, as the model lists it (such as high); given with the model or not at all.",
      ),
    ),
    permissionMode: Schema.optionalKey(
      describeWire(
        agentPermissionModeSchema,
        `${START_MODE_WORDS}Leave it out to run on your own permission mode, with from too.`,
      ),
    ),
    runsOn: Schema.optionalKey(
      describeWire(
        START_RUNS_ON,
        START_RUNS_ON_WORDS +
          "Leave it out to run where you run, the runsOn your instructions' own values name, " +
          "or with from where the agent it starts from runs; naming another place moves it there.",
      ),
    ),
  },
  named: {
    model: Schema.optionalKey(
      describeWire(
        modelChoiceSchema.fields.model,
        START_MODEL_WORDS +
          "Leave it and effort out to run on the member's default model and effort, or with " +
          "from on the model of the agent it starts from.",
      ),
    ),
    effort: Schema.optionalKey(
      describeWire(
        modelChoiceSchema.fields.effort,
        "The reasoning effort, as the model lists it (such as high); given with the model or not at all.",
      ),
    ),
    permissionMode: describeWire(
      agentPermissionModeSchema,
      `${START_MODE_WORDS}Every start names it, one with from included.`,
    ),
    runsOn: Schema.optionalKey(
      describeWire(
        START_RUNS_ON,
        START_RUNS_ON_WORDS +
          "Every start names it but one with from, which runs where the agent it starts from " +
          "runs unless it names another place, which moves it there.",
      ),
    ),
  },
} as const;

export const MEMBER_START_CHOICE_FIELDS = START_CHOICE_FIELDS.named;

export const FROM_MESSAGE_INPUT = Schema.optionalKey(
  describeWire(
    Schema.Trim,
    "For a Manager, the id of the member's chat message or automation run this is done for, " +
      'or "none" when acting on your own; required when your turn has several causes.',
  ),
);

const START_AGENT_INPUT = Schema.Struct({
  taskId: describeWire(
    TASK_REF_INPUT,
    "The task to start the agent on, by its id or its key, such as ACME-42: the taskId in " +
      `your instructions' own values for your own, the id ${AGENT_TOOL.LIST_TASKS} answered or ` +
      "the key for another, and with from the task of the agent it starts from.",
  ),
  prompt: Schema.optionalKey(describeWire(START_PROMPT, START_WORDS.prompt)),
  note: Schema.optionalKey(describeWire(START_PROMPT, START_WORDS.note)),
  images: Schema.optionalKey(forwardedImagesInput("with its first message")),
  title: Schema.optionalKey(
    describeWire(
      START_TITLE,
      `The agent's title from the start, how the developer sees it named: ${NAME_WORDS.AGENT}; ` +
        "leave it out to have it named from what it is told.",
    ),
  ),
  branch: Schema.optionalKey(
    describeWire(
      START_BRANCH,
      "The branch of the task's repository to clone the agent's checkout at and cut its own " +
        "branch from, such as the repository's default branch or the head branch of a pull " +
        "request it builds on; it must already be on GitHub. Required on a task with a " +
        "repository, except with from; leave it out for a task with no repository or a start " +
        "from another agent.",
    ),
  ),
  ...START_CHOICE_FIELDS.inherited,
  from: Schema.optionalKey(
    describeWire(
      START_FROM,
      "Another agent of your workspace to take over from, on its own task: the new agent is " +
        `handed its brief, its transcript (with ${PRODUCT_NAME}'s summary of the steps that do not fit), ` +
        "and a copy of its work, runs on its model unless you name one, and hears the note after them; " +
        `it takes no prompt and no branch. mode ${START_FROM_MODE.CONTINUE} continues the agent, ` +
        `which is archived unless it ran in a device's folder; mode ${START_FROM_MODE.FORK} forks it at messageId, and it goes on.`,
    ),
  ),
  fromMessage: FROM_MESSAGE_INPUT,
});

const readAgentRef = Schema.decodeUnknownResult(READ_AGENT_INPUT);
const readAgentAsked = Schema.decodeUnknownResult(CODER_READ_AGENT_INPUT);

const UPDATE_TASK_INPUT = Schema.Struct({
  taskId: describeWire(
    TASK_REF_INPUT,
    `The task, by its id as ${AGENT_TOOL.LIST_TASKS} or ${AGENT_TOOL.LIST_AGENTS} answered it, or by its key, such as ACME-42.`,
  ),
  name: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(TASK_BOUNDS.MAX_NAME_CHARS)),
      `Its new name, as the sidebar shows it, which its description's heading follows: ${NAME_WORDS.TASK}.`,
    ),
  ),
  repository: Schema.optionalKey(
    describeWire(
      Schema.NullOr(githubRepositoryFullNameSchema),
      "The GitHub repository its agents work in, as owner/name, which the workspace's GitHub " +
        "installation must reach; null for none.",
    ),
  ),
  pinned: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "true to pin it in the sidebar of the developer you work for, false to unpin it; their pin " +
        "alone, no other member's.",
    ),
  ),
  status: Schema.optionalKey(describeWire(taskStatusSchema, "Where the task now stands.")),
  priority: Schema.optionalKey(describeWire(taskPrioritySchema, TASK_PRIORITY_WORDS)),
  assignee: Schema.optionalKey(TASK_ASSIGNEE_INPUT),
  manager: Schema.optionalKey(TASK_MANAGER_INPUT),
  sectionId: Schema.optionalKey(
    describeWire(
      Schema.NullOr(wireUuidSchema),
      "The sidebar section the developer you work for keeps it in, by the id " +
        `${AGENT_TOOL.LIST_TASKS} or ${AGENT_TOOL.CREATE_SECTION} answered; it leaves the section ` +
        "it stood in and lands at the top of this one. null takes it out of its section, back " +
        "under Tasks.",
    ),
  ),
  parentTaskId: Schema.optionalKey(
    describeWire(
      Schema.NullOr(TASK_REF_INPUT),
      `The task to make it a child of, by ${TASK_REF_WORDS}: a task of ` +
        "your workspace working in the same repository, and neither this task nor one of its " +
        "sub-tasks; where its agents run stays its own. null takes it out from under its parent, " +
        "to stand at the top.",
    ),
  ),
  blockedBy: Schema.optionalKey(BLOCKED_BY_INPUT),
  blocks: Schema.optionalKey(BLOCKS_INPUT),
});

const UPDATE_TASK_CALL = Schema.Struct({
  ...UPDATE_TASK_INPUT.fields,
  archived: Schema.optionalKey(Schema.Unknown),
});

const readTaskUpdate = Schema.decodeUnknownResult(UPDATE_TASK_CALL);

const START_AGENT_CALL = Schema.Struct({
  ...START_AGENT_INPUT.fields,
  taskId: Schema.optionalKey(START_AGENT_INPUT.fields.taskId),
});

const RETIRED_START_KEYS = [
  { key: "task", refusal: START_AGENT_REFUSAL.TASK_KEY },
  { key: "newTask", refusal: START_AGENT_REFUSAL.NEW_TASK },
] as const;

const readStart = Schema.decodeUnknownResult(START_AGENT_CALL);
const readStartFrom = Schema.decodeUnknownResult(START_FROM);

function startFromOf(asked: typeof START_FROM.Type | undefined): AgentStartFrom | undefined {
  if (asked === undefined) return undefined;

  return asked.mode === START_FROM_MODE.FORK
    ? { agentId: asked.agentId, messageId: asked.messageId }
    : { agentId: asked.agentId };
}

export const LIST_AGENTS_TOOL = {
  name: AGENT_TOOL.LIST_AGENTS,
  description:
    "List the agents of your workspace, on any task and started by any member, yourself left out: " +
    `each with its id, title, model and effort, status (${Object.values(AGENT_STATUS).join(", ")}; ` +
    `${COMPLETED_STATUS_WORDS}) and why where it failed, ` +
    "its branch, one line of what it last did, its task and whether that is yours, " +
    "whether it is archived, whether it is private (isPrivate: a private Manager or an agent on " +
    "its tasks, which only that Manager's members see), and a Manager's face. The agents that matter to you come first: the agent that started you and " +
    "the agents you started, then those on your task, then the rest, the newest started first, at most " +
    `${WORKSPACE_AGENTS_LIST_LIMIT} a page, with nextOffset where more stand. ` +
    "Failed covers a session that ended for good, which no message reaches again: tell the " +
    "developer, or start a new agent to go on from its work. An agent " +
    "still running long after its last activity may have lost its session; a message to it " +
    "refused as ended for good settles it as failed.",
  inputSchema: AGENT_LIST_INPUT,
} as const;

export const TRANSCRIPT_PAGE_WORDS =
  "a page of its whole transcript: each line sent to it under who sent it, what it said, and which " +
  "tools it called on what, outputs left out, each entry cut to " +
  `${AGENT_TOOL_BOUNDS.AGENT_ENTRY_CHARS} characters and the page to ` +
  `${AGENT_TOOL_BOUNDS.PAGE_CHARS}, each of its own with the messageId of the message it ` +
  "stands in. The newest page comes first; pass the page's older as before to read back, " +
  `its newer as after to read on, or from ${TRANSCRIPT_FROM.START} for its first page.`;

export const CODER_READ_AGENT_TOOL = {
  name: AGENT_TOOL.READ_AGENT,
  description:
    "Read one agent of your workspace by its id, on any task and started by any member: " +
    `what ${AGENT_TOOL.LIST_AGENTS} says of it, the branch it pushed and its pull request, whose mention is its link ready to paste, ` +
    `and ${TRANSCRIPT_PAGE_WORDS} Pass includeInstructions: true to also read a Manager's ` +
    "resolved standing instructions on agent.instructions (for example, before editing them " +
    `with ${AGENT_TOOL.UPDATE_AGENT}). Read one to learn why an agent went quiet, what it is ` +
    "stuck on, or what was said to it, before you message it or decide what comes next. " +
    `A status of ${COMPLETED_STATUS_WORDS}. ` +
    "The agent is not told.",
  inputSchema: CODER_READ_AGENT_INPUT,
} as const;

export const START_LEAVES_TASK_WORDS =
  "The start leaves the task's assignee and status as they stand, and the agent's first turn " +
  "moves the task to In progress from any other status, as every agent's turn does.";

export const START_PAYER_WORDS =
  "No start names who pays: each turn of a cloud agent runs on the first of the member's " +
  "subscriptions and API keys for the model's provider, in the order Settings keeps them, that " +
  "has room (where none has, its first API key, or with no key the subscription whose limit " +
  "resets soonest), and moves to the next when one hits its limit, " +
  "which may switch it between a subscription and an API key; an agent on a device runs on that " +
  "machine's own login whatever the member keeps.";

export const START_AGENT_TOOL = {
  name: AGENT_TOOL.START_AGENT,
  description:
    "Start a new agent on a task of your workspace, on its description or on the prompt given " +
    `in its place. ${START_LEAVES_TASK_WORDS} ` +
    "Start it on the task you work on, by your own taskId, for any part of that task's work, even one " +
    "that runs apart from yours, so its branch, pull request, and transcript stand under that task; " +
    "name another task only for work unrelated to it, or where the developer asked for that, and for " +
    `work that should stand as a task of its own, make it with ${AGENT_TOOL.CREATE_TASK} first. ` +
    `${REUSE_FIRST_WORDS} ` +
    "This one call carries everything the agent is told as it starts, and it sets to work at once, " +
    "so never follow it with a message to the agent unless there is something new to say. " +
    "It answers the agent's model, effort, permissionMode, and runsOn, whether named or your own. " +
    "The agent messages you when it finishes or needs you. " +
    "It carries the connected apps and MCP servers of the developer you work for, or on a " +
    "teammate's Mac that teammate's, whoever asked for the work. " +
    `A rejected model or effort lists the choices, which ${AGENT_TOOL.LIST_MODELS} lists beforehand. ` +
    "Use from to continue an agent that failed, ended, or ran out of context, again if need be, " +
    "or to fork one; that start copies its work and summarizes its transcript, so it may take a " +
    "minute to answer.",
  inputSchema: START_AGENT_INPUT,
} as const;

export const LIST_MODELS_TOOL = {
  name: AGENT_TOOL.LIST_MODELS,
  description:
    `List the models you may start an agent on with ${AGENT_TOOL.START_AGENT}, as the ` +
    "member you act for is offered them: each with its catalog id, its name, its efforts, and " +
    "its contextWindows, the standard and the long with each one's size in tokens and what the " +
    "long one costs as a multiple of the standard price, or none where it runs on one window; " +
    "and its payers, the kinds of credential the member keeps that pay for it (subscription, " +
    "api_key, both, or none where nothing does), which a start never picks between, since each " +
    "turn of a cloud agent takes the first with room; " +
    "and the member's default, with the window it runs on, which the app's own Starts and a " +
    `Manager's ${AGENT_TOOL.START_AGENT} without model run on; ` +
    `a coding agent's ${AGENT_TOOL.START_AGENT} call that leaves model and effort out runs on its own. ` +
    "Call it before you name a model, an effort, or a context window, which you name only where the " +
    `developer asked for one or their instructions or memory name it. Name an agentId to list instead what that agent may move to with ` +
    `${AGENT_TOOL.UPDATE_AGENT}: its own provider's models alone, and only the speeds and ` +
    "context windows its harness takes.",
  inputSchema: LIST_MODELS_INPUT,
} as const;

export const UPDATE_TASK_TOOL = {
  name: AGENT_TOOL.UPDATE_TASK,
  description:
    "Change a task of your workspace by its id, as the developer's own task menu would, on behalf " +
    "of the developer you work for; name at least one change, and several go in one call. Mark a task " +
    "Done, with status done, when the developer asks, or once its work is done and you are confident " +
    "they won't follow up; never just because you answered a question or ended a turn. Done " +
    "withdraws every ask still open on its " +
    "threads, so mark it done only once you no longer need them, and archives every agent on the " +
    `task, as ${AGENT_TOOL.ARCHIVE_AGENT} would but stopping none: an idle one at once, and one at ` +
    "work, you included, as its turn ends; Canceled does the same. A change of its status off Done brings those agents back, their " +
    "asks left withdrawn, while a turn that reopens the task does not. Never change a teammate's task still " +
    "in use unless the developer asked for it. A task is never archived: a settled one stands Done " +
    "or Canceled. A block is advice, never a lock. A child task works in its parent's " +
    "repository, so a parent working in another is refused, as is one under which the task would " +
    "descend from itself. A task's Manager stands apart from its assignee: name another Manager " +
    "to hand the task to it, or null to take it from under its Manager. Answers the task as it " +
    "now stands, `already` true where every change named already stood. Then say which tasks " +
    "you changed and how.",
  inputSchema: UPDATE_TASK_INPUT,
} as const;

export const STOP_AGENT_TOOL = {
  name: AGENT_TOOL.STOP_AGENT,
  description:
    "Stop an agent of your workspace by its id, as the developer's Stop button would: " +
    "its turn under way is canceled, while the agent, its transcript, and its branch stay, and a " +
    "later message starts a new turn. Stop an agent you or the developer started that is going the " +
    "wrong way, or one the developer asked you to stop; never a teammate's agent still in use " +
    "unless the developer asked for it. No agent stops itself. Every stop also cancels the agent's " +
    "booked wakeup and pauses the messages queued for it until a member resumes them, even where " +
    "`stopped` is false, an agent already idle. Then say which agent you stopped and why.",
  inputSchema: READ_AGENT_INPUT,
} as const;

const READ_PAGE_INPUT = Schema.Struct({
  pageId: describeWire(
    wireUuidSchema,
    `The page's id, as a mention of it, ${AGENT_TOOL.SHOW_PAGE}'s answer, or a link to it names.`,
  ),
  version: describeWire(
    Schema.Union([
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      Schema.Literal(READ_PAGE_VERSION.NEWEST),
    ]),
    `The version to read: its number, as ${AGENT_TOOL.SHOW_PAGE}'s answer or a mention of the page names it, or "${READ_PAGE_VERSION.NEWEST}" for the newest there is.`,
  ),
  offset: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      "How many of the HTML's characters to pass over: the nextOffset an earlier read of the same " +
        "version answered, to read on from there; leave it out for the start.",
    ),
  ),
});

const readPageAsked = Schema.decodeUnknownResult(READ_PAGE_INPUT);

export const READ_PAGE_TOOL = {
  name: AGENT_TOOL.READ_PAGE,
  description:
    "Read a page an agent showed in your workspace, by its id and the version you name, its " +
    `number or "${READ_PAGE_VERSION.NEWEST}": its title, the version read and the ` +
    "newest there is, its task, and its HTML, at most " +
    `${READ_PAGE_CHARS} characters a read, cut after a line where one ends within them. Where ` +
    "nextOffset is not null, more is left: call again with the version read and offset: nextOffset " +
    "for the rest. Read a page the developer pointed you at, or one another agent " +
    "showed, before you build on it or revise it; revise a page of your own task by showing it " +
    `again with ${AGENT_TOOL.SHOW_PAGE} and its id.`,
  inputSchema: READ_PAGE_INPUT,
} as const;

export const UPDATE_AGENT_REFUSAL = {
  UNREADABLE:
    `Not changed: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered and at least one ` +
    `change: a title of at most ${AGENT_BOUNDS.MAX_TITLE_CHARS} characters (empty clears ` +
    "it), a model with its effort, both or neither, a contextWindow only with them, pinned, " +
    "disabledServers as connection names, or a Manager's face or instructions; archive it with " +
    `${AGENT_TOOL.ARCHIVE_AGENT}.`,
  UNAVAILABLE: "Not changed: the models could not be read just now. The call may be made again.",
  NOT_A_MANAGER:
    "Not changed: only a Manager wears a face or keeps instructions, and that agent is a coding agent; leave face and instructions out.",
  CHIEF_OF_STAFF_NAME:
    "Not changed: a Chief of Staff's name is fixed; leave title out. Its face and model may change.",
  SWITCH_BUSY:
    "Not changed: that agent is working, or its goal runs, so it cannot move to another provider's model now; try again once it is idle.",
  SWITCH_MODE:
    "Not changed: that model's harness does not take the agent's permission mode; change its mode first.",
  SWITCH_MAC:
    "Not changed: the device that agent runs on has no harness for that model's provider set up.",
  SWITCH_NO_PAYER:
    "Not changed: no subscription or API key of its starter's pays for that model's provider.",
  SWITCH_UNAVAILABLE:
    "Not changed: the agent could not be moved just now. The call may be made again.",
} as const;

export const ARCHIVE_AGENT_REFUSAL = {
  UNREADABLE:
    `Not archived: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered as agentId, and ` +
    `why it is archived as reason, a sentence of at most ${AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS} ` +
    "characters, such as its pull request having merged.",
  UNREADABLE_UNARCHIVE: `Not brought back: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered as agentId.`,
  CHIEF_OF_STAFF: "Not archived: a member's Chief of Staff is never archived.",
  SELF: "Not archived: that id is your own, and an agent does not archive itself; say you are done, and the developer archives you.",
  NOT_READY:
    "Not archived: that agent's turn is still coming up, so there is no turn to stop yet; call " +
    "again in a moment.",
  NATIVE_NOT_HERE:
    "Not archived: that agent runs on Claude Code or Codex, which cannot be reached from here " +
    "to stop its turn yet; a member archives it from the agent's own tab.",
  UNAVAILABLE:
    "Not archived: the service could not reach that agent's session to stop its turn just now. " +
    "The call may be made again.",
} as const;

const UPDATE_CHOICE_LEAD = "Not changed";

const CHOICE_OFF_HARNESS_WORDS =
  "that agent moved to another provider's harness while you asked; read it again with list_agents and choose again.";

function contextWindowRefusal(
  asked: { readonly model: string; readonly contextWindow?: string },
  listed: readonly OfferedModel[],
): string | undefined {
  const windows = contextWindowsOf(listed, asked.model);

  if (windows === undefined) {
    return asked.contextWindow === undefined
      ? undefined
      : `${asked.model} runs on one context window, so its ${AGENT_TOOL.LIST_MODELS} contextWindows are empty; leave contextWindow out.`;
  }

  if (asked.contextWindow !== undefined) return undefined;

  return (
    `${asked.model} offers two context windows, so name contextWindow: ` +
    `${CONTEXT_WINDOW.STANDARD} (${windows.standardTokens} tokens) or ` +
    `${CONTEXT_WINDOW.LONG} (${windows.longTokens} tokens), as ${AGENT_TOOL.LIST_MODELS} lists them.`
  );
}

function updateNamesAChange(update: {
  readonly title?: string;
  readonly model?: string;
  readonly effort?: string;
  readonly contextWindow?: string;
  readonly pinned?: boolean;
  readonly disabledServers?: readonly string[];
  readonly face?: ManagerFace;
  readonly instructions?: string;
}): boolean {
  const { title, model, effort, contextWindow, pinned, disabledServers, face, instructions } =
    update;

  const changes = [title, model, pinned, disabledServers, face, instructions];

  if ((model === undefined) !== (effort === undefined)) return false;

  if (contextWindow !== undefined && model === undefined) return false;

  return changes.some((field) => field !== undefined);
}

const UPDATE_AGENT_INPUT = Schema.Struct({
  agentId: AGENT_ID,
  title: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS)),
      `The agent's title as its tab shows it: ${NAME_WORDS.AGENT}; empty clears it, so the tab ` +
        "shows the model's name.",
    ),
  ),
  model: Schema.optionalKey(
    describeWire(
      modelChoiceSchema.fields.model,
      `The model it runs on from its next step, by its catalog id as ${AGENT_TOOL.LIST_MODELS} ` +
        "answers it; given with the effort or not at all.",
    ),
  ),
  effort: Schema.optionalKey(
    describeWire(
      modelChoiceSchema.fields.effort,
      "The reasoning effort, as the model lists it; given with the model or not at all.",
    ),
  ),
  contextWindow: Schema.optionalKey(
    describeWire(
      contextWindowSchema,
      `The context window it runs on, standard or long, as ${AGENT_TOOL.LIST_MODELS}' ` +
        "contextWindows lists the model's; required with a model that lists two, and refused " +
        "with one whose list is empty.",
    ),
  ),
  pinned: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "Whether the developer you work for keeps it pinned in their sidebar, the pin theirs alone.",
    ),
  ),
  disabledServers: Schema.optionalKey(
    describeWire(
      disabledServersSchema,
      "The MCP servers switched off for the agent, by connection name, the whole list, which " +
        "replaces the one standing; empty switches every server back on. Its next turn reads it.",
    ),
  ),
  face: Schema.optionalKey(
    describeWire(
      managerFacePickSchema,
      "A Manager's face, the whole of it, as its Settings pick it: a character and a color, " +
        "and one emoji or one Lucide icon, by its kebab-case name, worn in the character's " +
        "place, or neither. Refused for a coding agent.",
    ),
  ),
  instructions: Schema.optionalKey(
    describeWire(
      managerInstructionsSchema,
      "A Manager's instructions, the whole text, which replaces what stands and which it " +
        `follows from its next turn; read what stands first with ${AGENT_TOOL.READ_AGENT} ` +
        "(includeInstructions: true) before editing another Manager's instructions, and pass " +
        "empty to clear them. Refused for a coding agent.",
    ),
  ),
}).check(Schema.makeFilter(updateNamesAChange));

const readUpdateAsked = Schema.decodeUnknownResult(UPDATE_AGENT_INPUT);

export const UPDATE_AGENT_TOOL = {
  name: AGENT_TOOL.UPDATE_AGENT,
  description:
    "Change an agent of your workspace by its id, as the developer's own menu, model chip, and " +
    "composer would, for the developer you work for: rename it, move it to another model, effort, " +
    "and context window from its next step, the window named wherever the model's " +
    `${AGENT_TOOL.LIST_MODELS} contextWindows are not empty, pin it, or replace the MCP servers ` +
    "switched off for it, or change a Manager's face or instructions as its Settings would " +
    `(read another Manager's standing instructions first with ${AGENT_TOOL.READ_AGENT} and ` +
    "includeInstructions: true); the changes land together or not at all. Change a teammate's agent " +
    "still in use only where the developer asked for it. A rejected model or effort lists the " +
    "choices. Then say which agent you changed and how.",
  inputSchema: UPDATE_AGENT_INPUT,
} as const;

const ARCHIVE_AGENT_INPUT = Schema.Struct({
  agentId: AGENT_ID,
  reason: describeWire(
    Schema.Trim.check(
      Schema.isNonEmpty(),
      Schema.isMaxLength(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS),
    ),
    "Why it is archived, in a short sentence the developer reads on its archived banner " +
      "beside your name, such as its pull request having merged.",
  ),
});

const readArchiveAsked = Schema.decodeUnknownResult(ARCHIVE_AGENT_INPUT);

export const ARCHIVE_AGENT_TOOL = {
  name: AGENT_TOOL.ARCHIVE_AGENT,
  description:
    "Archive an agent of your workspace by its id, as the developer's Archive agent would, for " +
    "the developer you work for: it is stopped first, as " +
    `${AGENT_TOOL.STOP_AGENT} would, an idle one too, and its open asks are withdrawn; then it leaves every list ` +
    "but the archived ones, takes no message, and is not woken by GitHub or an automation. Its " +
    "transcript, branch, and pull request are kept, but one on a member's device has its folder " +
    "removed there, so what it never pushed is lost. Archive a helper agent whose work is done, " +
    "such as one whose pull request merged, or one the developer asked you to clean up, with a " +
    "short reason; never a teammate's agent still in use unless the developer asked for it. No " +
    `agent archives itself. ${AGENT_TOOL.UNARCHIVE_AGENT} brings one back. Then say which agent ` +
    "you archived and why.",
  inputSchema: ARCHIVE_AGENT_INPUT,
} as const;

export const UNARCHIVE_AGENT_TOOL = {
  name: AGENT_TOOL.UNARCHIVE_AGENT,
  description:
    "Bring an archived agent of your workspace back by its id, as the developer's Unarchive " +
    "would: it stands in its task's lists again and takes messages, its archive's record " +
    "cleared; it starts no turn, and the asks its archive withdrew stay withdrawn. One not " +
    "archived is answered as it stands. Then say which agent you brought back.",
  inputSchema: READ_AGENT_INPUT,
} as const;

const TASK_OPEN_STATUSES = [TASK_STATUS.BACKLOG, TASK_STATUS.TODO, TASK_STATUS.IN_PROGRESS];

const LIST_TASKS_INPUT = Schema.Struct({
  nameContains: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(200)),
      "Only the tasks whose name or repository holds each of these as a whole word, whatever " +
        "their case and punctuation, so ski finds no skill; leave it out for all.",
    ),
  ),
  repository: Schema.optionalKey(
    describeWire(
      githubRepositoryFullNameSchema,
      "Only the tasks working in this repository, as owner/name; leave it out for all.",
    ),
  ),
  manager: Schema.optionalKey(
    describeWire(
      Schema.NullOr(Schema.String),
      `Only the tasks under this Manager, by its id as ${AGENT_TOOL.LIST_AGENTS} answered it or ` +
        "its agent mention link, or null for the tasks under none; leave it out for all.",
    ),
  ),
  status: Schema.optionalKey(
    describeWire(
      Schema.Union([taskStatusSchema, Schema.Array(taskStatusSchema).check(Schema.isMinLength(1))]),
      "Only the tasks at this status, or at any status of a list, such as " +
        `${JSON.stringify(TASK_OPEN_STATUSES)} for the open ones; omit for all.`,
    ),
  ),
  assignee: Schema.optionalKey(
    describeWire(
      taskAssigneeWrittenSchema,
      "Only the tasks assigned to this member, by their mention link, or null for the tasks no " +
        "one is assigned to; leave it out for all.",
    ),
  ),
  offset: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      "How many of the matching tasks to pass over, newest first: the nextOffset an earlier list " +
        "answered, to read the next page; leave it out for the first.",
    ),
  ),
});

const readTasksAsked = Schema.decodeUnknownResult(LIST_TASKS_INPUT);

export const LIST_TASKS_TOOL = {
  name: AGENT_TOOL.LIST_TASKS,
  description:
    "List the tasks of your workspace, started by any member, the Done and Canceled ones " +
    "among them: each with its id, its key (such as ACME-42), its name, status, priority, " +
    "assignee's mention link, the mention link of the Manager it is under (null for none), " +
    "repository, who started it, whether it is the task you work on, " +
    "its followers (each with their name and id, and whether its agents may use their machines), " +
    "and the sectionId of the sidebar section the developer you work for keeps it in, the newest " +
    `first and at most ${TASKS_LIST_LIMIT} a page, with nextOffset where more stand and total, ` +
    "how many match in all; and beside " +
    "them every section that developer keeps in this workspace's sidebar, by its id and title.",
  inputSchema: LIST_TASKS_INPUT,
} as const;

const CONTINUATION_NAME = "its continuation";

const ENTRY_WORDS = {
  SAID: "Said",
} as const;

const decodeUsageLimit = Schema.decodeUnknownOption(UsageLimitNoticeSchema);

function cut(text: string, maximumChars: number): string {
  return cutText(text.replace(/\s+/gu, " ").trim(), maximumChars);
}

const PLAN_CAPS_HELD_WORDS = "Every plan is at the usage cap its member set";

function usageLimitWords(notice: UsageLimitNotice): string {
  const next =
    notice.moved !== undefined
      ? `continuing on ${notice.moved.to}`
      : notice.resetsAt === null
        ? "send a message to continue"
        : `resumes at ${new Date(notice.resetsAt).toISOString()}`;

  return `${usageLimitTitle(notice)}; ${next}`;
}

const DEVICE_HELD_WORDS =
  "The device it runs on is offline; the message is delivered once the device is back online";

function heldWords(agent: Agent, turn: AgentLatestTurn | undefined): string | undefined {
  if (turn?.waitsOnDevice === true && turn.status === TURN_STATUS.QUEUED) return DEVICE_HELD_WORDS;

  if (turn?.waitsUntil == null) return undefined;

  if (turn.waitsOnCap === true) {
    return `${PLAN_CAPS_HELD_WORDS}; resumes at ${turn.waitsUntil.toISOString()}`;
  }

  const harness = noticeHarnessOf(undefined, agent.model);

  if (harness === undefined) return undefined;

  return usageLimitWords({
    agent: usageLimitAgentOf(harness),
    resetsAt: turn.waitsUntil.getTime(),
  });
}

interface EntryWords {
  readonly text: string;
  readonly callId?: string;
}

function journalEntriesOf(journal: StoredUIMessage): EntryWords[] {
  return journal.parts.flatMap((part): EntryWords[] => {
    if (isTextUIPart(part) && part.text.trim().length > 0) {
      return [{ text: `${ENTRY_WORDS.SAID}: ${part.text.trim()}` }];
    }

    if (isStoredToolPart(part)) return [{ text: callEntry(part), callId: part.toolCallId }];

    if (part.type === USAGE_LIMIT_PART) {
      return Option.match(decodeUsageLimit(part.data), {
        onNone: () => [],
        onSome: (notice) => [{ text: usageLimitWords(notice) }],
      });
    }

    return [];
  });
}

function entriesOf(journal: StoredUIMessage): string[] {
  return journalEntriesOf(journal).map((entry) => entry.text);
}

function rowEntriesOf(record: StoredMessageRecord, sent: LineSent | undefined): EntryWords[] {
  const { role, parts } = record.message;

  if (role === MESSAGE_ROLE.ASSISTANT) return journalEntriesOf(record.message);

  if (role !== MESSAGE_ROLE.USER) return [];
  const words = lineWords(parts).trim();

  return words === "" ? [] : [{ text: `${senderName(sent)}: ${words}` }];
}

interface AgentReading {
  readonly id: string;
  readonly task: AgentTask | null;
  readonly onYourTask?: boolean;
  readonly archived: boolean;
  readonly isPrivate: boolean;
  readonly title: string;
  readonly model: string;
  readonly modelName: string;
  readonly effort: string;
  readonly status: AgentStatus;
  readonly failureReason?: AgentFailure;
  readonly waiting?: string;
  readonly repository: string | null;
  readonly branch: string | null;
  readonly activity: string | null;
  readonly lastActivityAt: string | null;
  readonly owns?: string;
  readonly face?: ManagerFace;
}

export const standingsOf = (agents: readonly Agent[]) =>
  Effect.gen(function* () {
    const standingOf = yield* standingsReached(
      agents.map((agent) => agent.conversationId),
      agents.map(({ id, conversationId }) => ({ id, conversationId })),
    );

    const now = yield* Clock.currentTimeMillis;

    return (agent: Agent) => {
      const standing = standingOf(agent.conversationId);
      const status = statusOfStanding(agent, standing, now);

      return {
        status,
        failureReason: status === AGENT_STATUS.FAILED ? agentFailureOf(standing.turn) : undefined,
        waiting: status === AGENT_STATUS.RUNNING ? heldWords(agent, standing.turn) : undefined,
      };
    };
  });

const offeredModels = Effect.flatMap(ModelCatalog, (catalog) => catalog.read);

const newestJournalsOf = (agents: readonly Agent[]) =>
  newestJournalsOfReached(
    agents.map((agent) => agent.conversationId),
    CODER_TOOL_SET,
  );

function lastTouchedOf(record: StoredMessageRecord): Date {
  const times = [record.createdAt, record.placedAt, record.finishedAt].flatMap((time) =>
    time === undefined ? [] : [time.getTime()],
  );

  return new Date(Math.max(...times));
}

const readAgentReading = (
  agent: Agent,
  task: AgentTaskReading,
  standing: {
    readonly status: AgentStatus;
    readonly failureReason: AgentFailure | undefined;
    readonly waiting: string | undefined;
  },
  newest: StoredMessageRecord | undefined,
  offered: readonly OfferedModel[],
): AgentReading => {
  const activity =
    newest === undefined
      ? undefined
      : entriesOf(newest.message)
          .map((entry) =>
            cut(redactCredentialsKeepingPaths(entry), AGENT_TOOL_BOUNDS.ACTIVITY_CHARS),
          )
          .at(-1);

  const owns = agent.kind === AGENT_KIND.MANAGER ? ownsOf(agent) : null;

  return {
    id: agent.id,
    ...task,
    archived: agent.archivedAt !== null,
    isPrivate: agent.isPrivate,
    title: agent.title ?? agent.model,
    model: agent.model,
    modelName: modelLabel(agent.model, offered),
    effort: agent.effort,
    status: standing.status,
    ...(standing.failureReason === undefined
      ? undefined
      : { failureReason: standing.failureReason }),
    ...(standing.waiting === undefined ? undefined : { waiting: standing.waiting }),
    repository: agent.repository,
    branch: agent.branch,
    activity: activity ?? null,
    lastActivityAt: newest === undefined ? null : lastTouchedOf(newest).toISOString(),
    ...(owns === null ? undefined : { owns }),
    ...(agent.kind === AGENT_KIND.MANAGER && agent.face != null ? { face: agent.face } : undefined),
  };
};

const publishedOf = (
  userId: string,
  agent: Agent,
): Effect.Effect<
  AgentPullRequestAnswer | undefined,
  never,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> =>
  Effect.map(
    Effect.result(Effect.tapError(agentPublishedUnwritten(userId, agent), logStoreFailureAmong)),
    (read) => (Result.isSuccess(read) ? read.success : undefined),
  );

export function callerAgent(caller: AgentCaller): Agent | undefined {
  return caller.kind === AGENT_CALLER.AGENT ? caller.agent : undefined;
}

export function callerUserId(caller: AgentCaller): string {
  return caller.kind === AGENT_CALLER.AGENT ? caller.agent.userId : caller.userId;
}

export function callerWorkspaceId(caller: AgentCaller): string {
  return caller.kind === AGENT_CALLER.AGENT ? caller.agent.organizationId : caller.workspaceId;
}

function callerTask(caller: AgentCaller): string | null {
  return caller.kind === AGENT_CALLER.AGENT ? caller.agent.taskId : null;
}

export function onYourTaskOf(
  caller: AgentCaller,
  taskId: string | null,
): { readonly onYourTask: boolean } | undefined {
  return caller.kind === AGENT_CALLER.AGENT
    ? { onYourTask: taskId !== null && taskId === caller.agent.taskId }
    : undefined;
}

export function isYourTaskOf(
  caller: AgentCaller,
  taskId: string,
): { readonly isYourTask: boolean } | undefined {
  return caller.kind === AGENT_CALLER.AGENT
    ? { isYourTask: taskId === caller.agent.taskId }
    : undefined;
}

function taskReadingOf(caller: AgentCaller, task: AgentTask | null): AgentTaskReading {
  return { task, ...onYourTaskOf(caller, task?.id ?? null) };
}

function taskAnswer({ task, onYourTask }: AgentTaskReading) {
  return {
    task: task === null ? null : { ...task },
    ...(onYourTask === undefined ? undefined : { onYourTask }),
  };
}

export const callerWorkspace = (
  caller: AgentCaller,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> =>
  caller.kind === AGENT_CALLER.AGENT
    ? ownAgentWorkspace(caller.agent.userId, caller.agent)
    : Effect.map(isWorkspaceMember(caller.userId, caller.workspaceId), (member) =>
        member ? Option.some(caller.workspaceId) : Option.none(),
      );

const agentRouteOf = (agent: Agent) =>
  Effect.map(nativeRouteOfReached(agent.conversationId), Option.getOrUndefined);

export const workspaceAgentOf = (caller: AgentCaller, agentId: string) =>
  Effect.gen(function* () {
    const workspace = yield* callerWorkspace(caller);

    if (Option.isNone(workspace)) return Option.none();
    const userId = callerUserId(caller);
    const found = yield* workspaceAgent(userId, workspace.value, agentId, callerAgent(caller)?.id);

    if (Option.isNone(found) || privateToAnother(answerReachOf(callerAgent(caller)), found.value)) {
      return Option.none();
    }

    const agent = found.value;
    const task = yield* agentTaskOf(userId, agent);

    return Option.some({
      agent,
      task: taskReadingOf(caller, task),
      workspaceId: workspace.value,
    });
  });

const writableAgentOf = (caller: AgentCaller, agentId: string) =>
  Effect.map(workspaceAgentOf(caller, agentId), (found) => {
    if (Option.isNone(found)) return Result.fail(AGENT_TOOL_REFUSAL.NO_AGENT);

    return writesAgent(answerReachOf(callerAgent(caller)), found.value.agent)
      ? Result.succeed(found.value)
      : Result.fail(PUBLIC_READ_ONLY);
  });

export const answerableAgentOf = (caller: AgentCaller, agentId: string) =>
  Effect.gen(function* () {
    const found = yield* workspaceAgentOf(caller, agentId);

    if (Option.isNone(found)) return found;
    const reach = answerReachOf(callerAgent(caller));

    const named = yield* answerableAgents(reach, callerUserId(caller), [found.value.agent]);

    return named.length === 0 ? Option.none() : found;
  });

const taskOfCallerWorkspace = (caller: AgentCaller, taskId: string) =>
  Effect.gen(function* () {
    const workspace = yield* callerWorkspace(caller);

    if (Option.isNone(workspace)) return false;
    const owning = yield* readTaskWorkspace(callerUserId(caller), taskId);

    return Option.isSome(owning) && owning.value === workspace.value;
  });

const branchNeededRefusal = (
  caller: AgentCaller,
  taskId: string,
  branch: string | undefined,
  refused: string,
) =>
  Effect.gen(function* () {
    if (branch !== undefined) return undefined;
    const task = yield* readTaskHeader(callerUserId(caller), taskId);

    if (Option.isNone(task) || task.value.repository === null) return undefined;
    const repository = task.value.repository;

    const answers =
      callerAgent(caller) === undefined
        ? `${MEMBER_MCP_TOOL.LIST_REPOSITORIES} answers as defaultBranch`
        : `\`gh api repos/${repository} --jq .default_branch\` answers`;

    return (
      `${refused}: the task works in ${repository}, so name the branch to clone the agent's ` +
      `checkout at as branch, such as the repository's default branch, which ${answers}, or ` +
      "the head branch of a pull request it builds on."
    );
  });

export function agentToolRejected(reason: string): WireRecord {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

function withReset(words: string, refusal: HostedRefusal): string {
  if (refusal.provider !== undefined) {
    return `${words} The model's provider is connected as ${harnessNameOf(refusal.provider)}.`;
  }

  return refusal.resetsAt === undefined
    ? words
    : `${words} It resets at ${new Date(refusal.resetsAt).toISOString()}.`;
}

export function startRefusalWords(refusal: HostedRefusal): string {
  if (refusal.localAgentRefusal === LOCAL_AGENT_REFUSAL.NOT_OWNER) {
    return notOwnerWords(refusal.refusedDevice);
  }

  if (refusal.localAgentRefusal === LOCAL_AGENT_REFUSAL.VMS_UNAVAILABLE) {
    return vmsUnavailableWords(refusal.refusedDevice);
  }

  if (refusal.localAgentRefusal !== undefined) {
    return LOCAL_AGENT_REFUSAL_WORDS[refusal.localAgentRefusal];
  }

  return withReset(
    START_REFUSAL_WORDS.get(refusal.error) ?? START_AGENT_REFUSAL.UNAVAILABLE,
    refusal,
  );
}

function choiceRefusal(
  choice: ModelChoice | undefined,
  offered: readonly OfferedModel[],
  lead = "Not started",
): string {
  const refused =
    choice === undefined
      ? "the model of the agent it starts from is no longer offered, so name model and effort"
      : `no offered model is ${choice.model} at effort ${choice.effort}`;

  return `${lead}: ${refused}. ${offeredChoicesWords(offered)}`;
}

export function modelChoiceRefusalWords(
  choice: ModelChoice | undefined,
  refused: Pick<ModelChoiceRefused, "offered" | "unrunnable">,
  lead?: string,
): string {
  return refused.unrunnable === undefined
    ? choiceRefusal(choice, refused.offered, lead)
    : unrunnableRefusal(refused.unrunnable, refused.offered, lead);
}

function ownChoiceRefusal(choice: ModelChoice, offered: readonly OfferedModel[]): string {
  return (
    `Not started: your own model, ${choice.model} at effort ${choice.effort}, which a start ` +
    "leaving model and effort out runs on, is not offered for this start, so name model and " +
    `effort. ${offeredChoicesWords(offered)}`
  );
}

const CREDENTIAL_WORDS = {
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: "a Claude plan",
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: "a ChatGPT plan",
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: "a Gemini plan",
} as const satisfies Record<Exclude<ProviderKeyKind, typeof PROVIDER_KEY_KIND.API_KEY>, string>;

const VOWEL_LEAD = /^[AEIOU]/;

function credentialWords(provider: ModelProvider, kind: ProviderKeyKind): string {
  if (kind !== PROVIDER_KEY_KIND.API_KEY) return CREDENTIAL_WORDS[kind];
  const { keyName } = HARNESS_SPEC[harnessOfProvider(provider)];

  return `${VOWEL_LEAD.test(keyName) ? "an" : "a"} ${keyName}`;
}

function unrunnableRefusal(
  model: OfferedModel,
  offered: readonly OfferedModel[],
  lead = "Not started",
): string {
  const runs = (model.credentials ?? [])
    .map((kind) => credentialWords(model.provider, kind))
    .join(" or ");

  return (
    `${lead}: ${model.name} runs only on ${runs}, which is not what pays for your ` +
    `${harnessNameOf(model.provider)} agents. ${offeredChoicesWords(offered)}`
  );
}

function offeredChoicesWords(offered: readonly OfferedModel[]): string {
  const choices = offered.map((model) => `${model.id} (${model.efforts.join(", ")})`).join("; ");

  return `The choices are: ${choices}.`;
}

function runOfCaller(calling: Agent) {
  return Effect.map(currentAutomationRun(calling.id), (current) =>
    Option.getOrElse(current, () => calling.automationRunId ?? undefined),
  );
}

const startedReading = (agent: Agent, offered: readonly OfferedModel[], caller: AgentCaller) =>
  Effect.gen(function* () {
    const standing = yield* standingsOf([agent]);

    return {
      id: agent.id,
      title: agentName(agent),
      model: agent.model,
      modelName: modelLabel(agent.model, offered),
      effort: agent.effort,
      permissionMode: permissionModeOf(agent),
      runsOn: agentRunsOnOf(agent),
      status: standing(agent).status,
      ...onYourTaskOf(caller, agent.taskId),
    };
  });

export const orStoreRefusal = <R>(
  effect: Effect.Effect<WireRecord, StoreFailure | BlobStoreFailure, R>,
): Effect.Effect<WireRecord, never, R> =>
  Effect.catch(effect, (failure) =>
    Effect.as(logStoreFailure(failure), agentToolRejected(AGENT_TOOL_REFUSAL.STORE)),
  );

const startedBefore = (call: AgentCall, userId: string) =>
  Effect.gen(function* () {
    const { caller } = call;
    const made = yield* readAgentByKey(userId, call.clientKey);

    if (Option.isNone(made)) return Option.none<WireRecord>();
    const agent = made.value;
    const workspace = yield* callerWorkspace(caller);

    if (Option.isNone(workspace) || agent.organizationId !== workspace.value) {
      return Option.some(agentToolRejected(START_AGENT_REFUSAL.NO_SUCH_TASK));
    }

    const reading = yield* startedReading(agent, yield* offeredModels, caller);
    const from = agent.startedFrom;

    const continuedBy =
      from === null || from.messageId !== undefined
        ? []
        : yield* earlierContinuationsOf(
            { userId, workspaceId: workspace.value, taskId: agent.taskId },
            from.agentId,
            agent.id,
          );

    return Option.some<WireRecord>({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: reading,
      ...earlierContinuations(continuedBy, agent.id),
    });
  });

function readingRecord(reading: AgentReading): WireRecord {
  const { face, ...rest } = reading;

  return {
    ...rest,
    task: reading.task === null ? null : { ...reading.task },
    ...(face === undefined ? undefined : { face: { ...face } }),
  };
}

const listedReadings = (
  caller: AgentCaller,
  listed: readonly Agent[],
  taskOf: (agent: Agent) => AgentTask | null,
) =>
  Effect.gen(function* () {
    const reach = answerReachOf(callerAgent(caller));
    const agents = yield* answerableAgents(reach, callerUserId(caller), listed);
    const standing = yield* standingsOf(agents);
    const newest = yield* newestJournalsOf(agents);
    const offered = yield* offeredModels;

    return agents.map((agent) =>
      readingRecord(
        readAgentReading(
          agent,
          taskReadingOf(caller, taskOf(agent)),
          standing(agent),
          newest.get(agent.conversationId),
          offered,
        ),
      ),
    );
  });

export function runListAgents(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const { caller } = call;
  const narrowed = listedFilter(input);

  if (Result.isFailure(narrowed)) return Effect.succeed(agentToolRejected(narrowed.failure));

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const userId = callerUserId(caller);
      const { taskId: taskRef } = narrowed.success;

      const listedTask =
        taskRef === undefined
          ? Result.succeed(undefined)
          : yield* taskIdOfInput(
              userId,
              workspace.value,
              { opening: "Not run", field: "taskId" },
              taskRef,
            );

      if (Result.isFailure(listedTask)) return agentToolRejected(listedTask.failure);

      const found = yield* workspaceAgentsOf(userId, workspace.value, callerAgent(caller), {
        ...narrowed.success,
        taskId: listedTask.success,
      }).pipe(
        Effect.map(Option.some),
        Effect.catchTag("StatusScanSpent", () => Effect.succeed(Option.none())),
      );

      if (Option.isNone(found)) {
        return agentToolRejected(AGENT_LIST_FILTER_REFUSAL.STATUS_SCAN_SPENT);
      }

      const listed = found.value;
      const { taskOf, nextOffset } = listed;

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agents: yield* listedReadings(caller, listed.agents, taskOf),
        nextOffset,
      };
    }),
  );
}

const PAGE_WAY = {
  BACK: "back",
  ON: "on",
} as const;

type PageWay = (typeof PAGE_WAY)[keyof typeof PAGE_WAY];

export interface PageAsked {
  readonly way: PageWay;
  readonly place: TranscriptPlace | undefined;
  readonly entries: number;
}

export interface PageEntry {
  readonly place: TranscriptPlace;
  readonly messageId: string | undefined;
  readonly lineId: string | undefined;
  readonly text: string;
  readonly callId: string | undefined;
}

export interface PageRead {
  readonly entries: readonly PageEntry[];
  readonly more: boolean;
}

function isBefore(one: TranscriptPlace, other: TranscriptPlace): boolean {
  return one.seq < other.seq || (one.seq === other.seq && one.entry < other.entry);
}

function liesPast(place: TranscriptPlace, asked: PageAsked): boolean {
  if (asked.place === undefined) return true;

  return asked.way === PAGE_WAY.BACK ? isBefore(place, asked.place) : isBefore(asked.place, place);
}

function pageEntriesOf(
  record: StoredMessageRecord,
  sent: LineSent | undefined,
  way: PageWay,
): PageEntry[] {
  const entries = rowEntriesOf(record, sent).map(({ text, callId }, entry) => ({
    place: { seq: record.seq, entry },
    messageId: record.message.role === MESSAGE_ROLE.ASSISTANT ? record.id : undefined,
    lineId: record.message.role === MESSAGE_ROLE.USER ? record.id : undefined,
    text: cutText(text, AGENT_TOOL_BOUNDS.AGENT_ENTRY_CHARS),
    callId,
  }));

  return way === PAGE_WAY.BACK ? entries.reverse() : entries;
}

interface PageRows {
  readonly rows: readonly StoredMessageRecord[];
  readonly next: number | undefined;
}

const pageRowsAt = (target: ConversationTarget, way: PageWay, at: number) => {
  const { PAGE_ROWS } = AGENT_TOOL_BOUNDS;
  const { userId, conversationId } = target;

  return Effect.map(
    way === PAGE_WAY.BACK
      ? listMessagesBefore(userId, conversationId, CODER_TOOL_SET, at, PAGE_ROWS)
      : listMessagesFrom(userId, conversationId, CODER_TOOL_SET, at, PAGE_ROWS),
    (read): PageRows | undefined => {
      if (!read.ok) return undefined;
      const rows = read.value;
      const ordered = way === PAGE_WAY.BACK ? rows.toReversed() : rows;
      const last = ordered.at(-1);
      const next = way === PAGE_WAY.BACK ? last?.seq : (last?.seq ?? 0) + 1;

      return { rows: ordered, next: rows.length < PAGE_ROWS ? undefined : next };
    },
  );
};

export const transcriptPage = (target: ConversationTarget, asked: PageAsked) =>
  Effect.gen(function* () {
    const entries: PageEntry[] = [];
    let chars = 0;

    let at: number | undefined =
      asked.way === PAGE_WAY.BACK
        ? asked.place === undefined
          ? Number.MAX_SAFE_INTEGER
          : asked.place.seq + 1
        : (asked.place?.seq ?? 0);

    while (at !== undefined) {
      const rowsRead: PageRows | undefined = yield* pageRowsAt(target, asked.way, at);

      if (rowsRead === undefined) return undefined;
      const { rows, next }: PageRows = rowsRead;

      const senders = yield* lineSendersOf(
        { userId: target.userId, conversationId: target.conversationId },
        rows.filter((row) => row.message.role === MESSAGE_ROLE.USER).map((row) => row.id),
      );

      const read = rows.flatMap((row) => pageEntriesOf(row, senders.get(row.id), asked.way));

      for (const entry of read.filter((each) => liesPast(each.place, asked))) {
        const full =
          entries.length === asked.entries ||
          (entries.length > 0 && chars + entry.text.length > AGENT_TOOL_BOUNDS.PAGE_CHARS);

        if (full) return { entries, more: true } satisfies PageRead;
        entries.push(entry);
        chars += entry.text.length;
      }

      at = next;
    }

    return { entries, more: false } satisfies PageRead;
  });

export function pageAskedOf(
  asked: Pick<typeof CODER_READ_AGENT_INPUT.Type, "from" | "before" | "after" | "entries">,
): PageAsked | undefined {
  const entries = asked.entries ?? AGENT_TOOL_BOUNDS.MAX_PAGE_ENTRIES;

  if (asked.before !== undefined && asked.after !== undefined) return undefined;

  if (asked.before !== undefined) return { way: PAGE_WAY.BACK, place: asked.before, entries };

  if (asked.after !== undefined) return { way: PAGE_WAY.ON, place: asked.after, entries };
  const way = asked.from === TRANSCRIPT_FROM.START ? PAGE_WAY.ON : PAGE_WAY.BACK;

  return { way, place: undefined, entries };
}

export function pageAnswer(
  asked: PageAsked,
  page: PageRead,
  said: (entry: PageEntry) => WireRecord,
): WireRecord {
  const back = asked.way === PAGE_WAY.BACK;
  const entries = back ? page.entries.toReversed() : page.entries;
  const first = entries[0];
  const last = entries.at(-1);
  const older = (back ? page.more : asked.place !== undefined) ? first?.place : undefined;
  const newer = (back ? asked.place !== undefined : page.more) ? last?.place : undefined;

  return {
    transcript: entries.map(said),
    ...(older === undefined ? undefined : { older: { ...older } }),
    ...(newer === undefined ? undefined : { newer: { ...newer } }),
  };
}

function readAgentEntry({ messageId, lineId, text }: PageEntry): WireRecord {
  return {
    ...(messageId === undefined ? undefined : { messageId }),
    ...(lineId === undefined ? undefined : { lineId }),
    text,
  };
}

export function queueRecord(queue: AgentQueue): WireRecord {
  return {
    messages: queue.messages.map((message) => ({
      id: message.id,
      text: cutText(message.text, AGENT_TOOL_BOUNDS.QUEUED_CHARS),
      ...(message.files === undefined ? undefined : { files: message.files.length }),
      ...(message.editing ? { held: true } : undefined),
    })),
    ...(queue.paused === undefined ? undefined : { paused: { ...queue.paused } }),
  };
}

const resolvedInstructionsOf = (agent: Agent) =>
  Effect.gen(function* () {
    if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF && agent.instructions === null) {
      const names = yield* readAccountNames([agent.userId]);

      return resolvedManagerInstructions(agent, names.get(agent.userId)) ?? "";
    }

    return resolvedManagerInstructions(agent) ?? "";
  });

const agentStandingOf = (caller: AgentCaller, agentId: string, includeInstructions = false) =>
  Effect.gen(function* () {
    const found = yield* answerableAgentOf(caller, agentId);

    if (Option.isNone(found)) return Option.none();
    const { agent, task } = found.value;
    const standing = yield* standingsOf([agent]);
    const newest = yield* newestJournalsOf([agent]);

    const reading = readAgentReading(
      agent,
      task,
      standing(agent),
      newest.get(agent.conversationId),
      yield* offeredModels,
    );

    const instructions =
      includeInstructions && agent.kind === AGENT_KIND.MANAGER
        ? yield* resolvedInstructionsOf(agent)
        : undefined;

    const queue = yield* queueOnPage(agent.id);

    return Option.some({
      agent,
      reading: {
        ...readingRecord(reading),
        ...(instructions === undefined ? undefined : { instructions }),
      },
      queue: queue.messages.length === 0 ? undefined : queueRecord(queue),
    });
  });

export function pullRequestMention(
  pullRequest: Pick<AgentPullRequest, "number" | "title" | "url">,
): string {
  return mentionMarkdownLink(`#${pullRequest.number} ${pullRequest.title}`, pullRequest.url);
}

export function runReadAgent(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readAgentAsked(input);
  const page = Result.isSuccess(asked) ? pageAskedOf(asked.success) : undefined;

  if (Result.isFailure(asked) || page === undefined) {
    return Effect.succeed(agentToolRejected(AGENT_TOOL_REFUSAL.UNREADABLE_PAGE));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const found = yield* agentStandingOf(
        call.caller,
        asked.success.agentId,
        asked.success.includeInstructions === true,
      );

      if (Option.isNone(found)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);
      const { agent, reading, queue } = found.value;
      const published = yield* publishedOf(callerUserId(call.caller), agent);
      const pullRequest = published?.pullRequest ?? null;
      const read = yield* transcriptPage(agent, page);

      if (read === undefined) return agentToolRejected(AGENT_TOOL_REFUSAL.UNREADABLE_TRANSCRIPT);

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: reading,
        ...(published === undefined
          ? undefined
          : {
              published: {
                branch: published.branch,
                pullRequest:
                  pullRequest === null
                    ? null
                    : { ...pullRequest, mention: pullRequestMention(pullRequest) },
              },
            }),
        ...(queue === undefined ? undefined : { queue }),
        ...pageAnswer(page, read, readAgentEntry),
      };
    }),
  );
}

export function runReadAgentStanding(
  call: AgentReadCall,
  agentId: string,
  includeInstructions = false,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  return orStoreRefusal(
    Effect.map(agentStandingOf(call.caller, agentId, includeInstructions), (found) =>
      Option.match(found, {
        onNone: () => agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT),
        onSome: ({ reading, queue }) => ({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          agent: reading,
          ...(queue === undefined ? undefined : { queue }),
        }),
      }),
    ),
  );
}

export const agentWaitStandingOf = (caller: AgentCaller, agentId: string) =>
  Effect.gen(function* () {
    const found = yield* answerableAgentOf(caller, agentId);

    if (Option.isNone(found)) return Option.none();
    const { agent, task } = found.value;

    const standingOf = yield* standingsReached(
      [agent.conversationId],
      [{ id: agent.id, conversationId: agent.conversationId }],
    );

    const now = yield* Clock.currentTimeMillis;
    const standing = standingOf(agent.conversationId);
    const status = statusOfStanding(agent, standing, now);
    const newest = (yield* newestJournalsOf([agent])).get(agent.conversationId);

    const edge = statusClockEdge(standing.turn, {
      createdAt: agent.createdAt,
      now,
      blank: startedBlank(agent),
      boot: standing.boot,
    });

    return Option.some({
      conversationId: agent.conversationId,
      manager: agent.kind === AGENT_KIND.MANAGER,
      turnId: standing.turn?.id ?? null,
      newestMessageId: newest?.id ?? null,
      edge,
      reading: readAgentReading(
        agent,
        task,
        {
          status,
          failureReason: status === AGENT_STATUS.FAILED ? agentFailureOf(standing.turn) : undefined,
          waiting: status === AGENT_STATUS.RUNNING ? heldWords(agent, standing.turn) : undefined,
        },
        newest,
        yield* offeredModels,
      ),
    });
  });

interface EarlierContinuation {
  readonly id: string;
  readonly title: string;
}

interface SourceLanding {
  readonly place: StartWhere;
  readonly continuedBy: readonly EarlierContinuation[];
  readonly model: string;
}

const earlierContinuationsOf = (
  at: { readonly userId: string; readonly workspaceId: string; readonly taskId: string | null },
  sourceId: string,
  upTo?: string,
) =>
  Effect.gen(function* () {
    const continuations = (yield* continuationsOf(at.userId, [sourceId])).get(sourceId) ?? [];
    const whole = continuations.filter((each) => each.messageId === undefined);
    const cut = whole.findIndex((each) => each.agentId === upTo);
    const earlier = cut < 0 ? whole : whole.slice(0, cut);

    return earlier.map(
      (each): EarlierContinuation => ({
        id: each.agentId,
        title: each.title ?? CONTINUATION_NAME,
      }),
    );
  });

const startedThrough = (userId: string, agentId: string, ancestorId: string) =>
  Effect.gen(function* () {
    const seen = new Set<string>();
    let at: string | null = agentId;

    while (at !== null && !seen.has(at)) {
      seen.add(at);
      const read: Option.Option<Agent> = yield* readAgent(userId, at);
      at = Option.isSome(read) ? read.value.startedByAgentId : null;

      if (at === ancestorId) return true;
    }

    return false;
  });

const sourceLanding = (
  caller: AgentCaller,
  from: AgentStartFrom,
  named: string,
): Effect.Effect<Result.Result<SourceLanding, string>, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const found = yield* workspaceAgentOf(caller, from.agentId);

    if (Option.isNone(found)) return Result.fail(START_AGENT_REFUSAL.NO_SOURCE);
    const { agent: source, workspaceId } = found.value;

    if (named !== source.taskId) {
      return Result.fail(START_AGENT_REFUSAL.SOURCE_OTHER_TASK);
    }

    if (sandboxLacks(source, SANDBOX_CAPABILITY.DRIVE_FORK)) {
      return Result.fail(START_AGENT_REFUSAL.SOURCE_IN_HOST_VM);
    }

    const place = placeOfAgent(source);

    if (from.messageId !== undefined) {
      const { userId, conversationId } = source;
      const role = MESSAGE_ROLE.ASSISTANT;
      const at = yield* messageSeqOf(userId, conversationId, from.messageId, role);

      if (Option.isNone(at)) return Result.fail(START_AGENT_REFUSAL.NO_MESSAGE);

      return Result.succeed({ place, continuedBy: [], model: source.model });
    }

    const calling = callerAgent(caller);

    if (
      calling !== undefined &&
      (yield* startedThrough(callerUserId(caller), calling.id, source.id))
    ) {
      return Result.fail(START_AGENT_REFUSAL.STARTER_CONTINUE);
    }

    const { status } = (yield* standingsOf([source]))(source);

    if (agentAtWork(status)) {
      return Result.fail(START_AGENT_REFUSAL.SOURCE_RUNNING);
    }

    const at = { userId: callerUserId(caller), workspaceId, taskId: source.taskId };
    const continuedBy = yield* earlierContinuationsOf(at, source.id);

    return Result.succeed({ place, continuedBy, model: source.model });
  });

function earlierContinuations(
  continuedBy: readonly EarlierContinuation[] | undefined,
  startedId: string,
): WireRecord {
  const earlier = (continuedBy ?? []).filter((each) => each.id !== startedId);

  return earlier.length === 0 ? {} : { earlierContinuations: earlier.map((each) => ({ ...each })) };
}

function startFromRefusalWords(refusal: HostedRefusal, from: AgentStartFrom | undefined): string {
  if (from !== undefined && refusal.error === HOSTED_API_ERROR.NOT_FOUND) {
    return START_AGENT_REFUSAL.NO_SOURCE;
  }

  if (from?.messageId !== undefined && refusal.error === HOSTED_API_ERROR.INVALID_REQUEST) {
    return START_AGENT_REFUSAL.NO_MESSAGE;
  }

  return startRefusalWords(refusal);
}

function forwarderOf(caller: AgentCaller): ImageForwarder {
  return {
    userId: callerUserId(caller),
    organizationId: callerWorkspaceId(caller),
    conversationId: callerAgent(caller)?.conversationId,
  };
}

function startModeRefusal(
  model: string | undefined,
  mode: AgentPermissionMode,
  own: boolean,
): string | undefined {
  const provider = model === undefined ? undefined : providerOf(model);

  if (provider === undefined) return undefined;
  const runtime = harnessOfProvider(provider);

  if (runtimeTakesMode(runtime, mode)) return undefined;
  const named = own ? `${mode}, your own, which a start leaving permissionMode out runs on` : mode;

  return (
    `Not started: ${model} runs on ${harnessNameOf(provider)}, which takes the permissionMode ` +
    `${modesOf(runtime).join(" or ")}, not ${named}. Name one of those, or start it on another model.`
  );
}

export function agentRunsOnOf(
  agent: Pick<Agent, "machine" | "deviceId">,
): AgentRunsOnRequest | null {
  const machine = agent.machine ?? AGENT_MACHINE.VERCEL;

  if (machine === AGENT_MACHINE.VERCEL) return { machine };

  return agent.deviceId === null || agent.deviceId === undefined
    ? null
    : { machine, deviceId: agent.deviceId };
}

const startTaskNamed = (caller: AgentCaller, written: string) =>
  Effect.gen(function* () {
    const workspace = yield* callerWorkspace(caller);

    if (Option.isNone(workspace)) return Result.fail(START_AGENT_REFUSAL.NO_SUCH_TASK);

    return yield* taskIdOfInput(
      callerUserId(caller),
      workspace.value,
      { opening: "Not started", field: "taskId" },
      written,
    );
  });

function startInputRefusal(
  caller: AgentCaller,
  start: typeof START_AGENT_CALL.Type,
): string | undefined {
  const { from } = start;

  if (from === undefined) return undefined;

  if (start.prompt !== undefined || start.branch !== undefined) {
    return START_AGENT_REFUSAL.FROM_WITH_PROMPT;
  }

  const self = from.agentId === callerAgent(caller)?.id;

  return self && from.mode === START_FROM_MODE.CONTINUE
    ? START_AGENT_REFUSAL.SELF_CONTINUE
    : undefined;
}

interface StartValues {
  readonly choice: ModelChoice | undefined;
  readonly permissionMode: AgentPermissionMode;
  readonly runsOn: typeof START_RUNS_ON.Type | undefined;
}

function managersPickModelRefusal(defaultChoice: ModelChoice, lead: string): string {
  return (
    `${lead}: the member turned off "Let Managers pick another model", so agents must use ` +
    `their default model (${defaultChoice.model}, effort ${defaultChoice.effort}).` +
    (lead === "Not started" ? " Leave model and effort out to use it." : "")
  );
}

function startValuesOf(
  calling: Agent | undefined,
  asked: typeof START_AGENT_CALL.Type,
  fromAgent: boolean,
): Result.Result<StartValues, string> {
  const named =
    asked.model !== undefined && asked.effort !== undefined
      ? { model: asked.model, effort: asked.effort }
      : undefined;

  if (calling === undefined) {
    if (asked.permissionMode === undefined) {
      return Result.fail(START_AGENT_REFUSAL.NO_PERMISSION_MODE);
    }

    if (!fromAgent && asked.runsOn === undefined) {
      return Result.fail(START_AGENT_REFUSAL.NO_RUNS_ON);
    }

    return Result.succeed({
      choice: named,
      permissionMode: asked.permissionMode,
      runsOn: asked.runsOn,
    });
  }

  const ownPlace = asked.runsOn !== undefined || fromAgent ? undefined : agentRunsOnOf(calling);

  if (ownPlace === null) return Result.fail(START_AGENT_REFUSAL.CALLER_PLACE_GONE);

  return Result.succeed({
    choice:
      named ??
      (fromAgent || calling.kind === AGENT_KIND.MANAGER
        ? undefined
        : { model: calling.model, effort: calling.effort }),
    permissionMode: asked.permissionMode ?? permissionModeOf(calling),
    runsOn: asked.runsOn ?? ownPlace,
  });
}

const runsOnOfStart = Effect.fnUntraced(function* (
  userId: string,
  runsOn: typeof START_RUNS_ON.Type | undefined,
): Effect.fn.Return<
  Result.Result<AgentRunsOnRequest | undefined, string>,
  StoreFailure,
  DatabaseServices
> {
  if (runsOn === undefined) return Result.succeed(undefined);

  if ("device" in runsOn) {
    const devices = yield* devicesSeenSince(userId, new Date(0));
    const matched = namedMachines(devices, runsOn.device);
    const [only] = matched;

    if (matched.length === 1 && only !== undefined) {
      return Result.succeed({ machine: AGENT_MACHINE.DEVICE, deviceId: only.id });
    }

    const teammates = matched.length === 0 ? yield* teammateMacOffers(userId) : [];
    const theirs = namedTeammateMacs(teammates, runsOn.device);
    const [their] = theirs;

    if (theirs.length === 1 && their !== undefined) {
      return Result.succeed({ machine: AGENT_MACHINE.DEVICE, deviceId: their.deviceId });
    }

    const now = yield* Clock.currentTimeMillis;
    const count = matched.length + theirs.length;

    return Result.fail(deviceNameRefusal(runsOn.device, count, devices, teammates, now));
  }

  return Result.succeed(runsOn);
});

export function runStartAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const retired = isRecord(input)
    ? RETIRED_START_KEYS.find(({ key }) => input[key] !== undefined)
    : undefined;

  if (retired !== undefined) return Effect.succeed(agentToolRejected(retired.refusal));
  const asked = readStart(input);

  if (isRecord(input) && input.from !== undefined && Result.isFailure(readStartFrom(input.from))) {
    return Effect.succeed(agentToolRejected(START_AGENT_REFUSAL.FROM_UNREADABLE));
  }

  if (
    Result.isFailure(asked) ||
    (asked.success.model === undefined) !== (asked.success.effort === undefined)
  ) {
    return Effect.succeed(agentToolRejected(START_AGENT_REFUSAL.UNREADABLE));
  }

  const { taskId: taskRef } = asked.success;
  const from = startFromOf(asked.success.from);
  const calling = callerAgent(call.caller);

  if (taskRef === undefined) {
    const taskless = calling !== undefined && callerTask(call.caller) === null;
    const branchless = from === undefined && asked.success.branch === undefined;

    return Effect.succeed(
      agentToolRejected(
        taskless
          ? branchless
            ? START_AGENT_REFUSAL.NO_OWN_TASK_NOR_BRANCH
            : START_AGENT_REFUSAL.NO_OWN_TASK
          : branchless
            ? START_AGENT_REFUSAL.NO_TASK_NOR_BRANCH
            : START_AGENT_REFUSAL.NO_TASK,
      ),
    );
  }

  const values = startValuesOf(calling, asked.success, from !== undefined);

  if (Result.isFailure(values)) return Effect.succeed(agentToolRejected(values.failure));
  const { choice, permissionMode, runsOn: runsOnAsked } = values.success;
  const { caller, agentSessions } = call;
  const refused = startInputRefusal(caller, asked.success);

  if (refused !== undefined) return Effect.succeed(agentToolRejected(refused));
  const { prompt } = asked.success;
  const ownTask = callerTask(caller);
  const userId = callerUserId(caller);

  return orStoreRefusal(
    Effect.gen(function* () {
      const elsewhere = from !== undefined || taskRef !== ownTask;

      if (elsewhere || asked.success.images !== undefined) {
        const before = yield* startedBefore(call, userId);

        if (Option.isSome(before)) return before.value;
      }

      const named = yield* startTaskNamed(caller, taskRef);

      if (Result.isFailure(named)) return agentToolRejected(named.failure);
      const taskId = named.success;

      if (from === undefined && taskId !== ownTask) {
        const reached = yield* taskOfCallerWorkspace(caller, taskId);

        if (!reached) return agentToolRejected(START_AGENT_REFUSAL.NO_SUCH_TASK);
      }

      const sideRefused = yield* taskWriteRefusal(
        answerReachOf(calling),
        userId,
        taskId,
        from === undefined ? START_AGENT_REFUSAL.NO_SUCH_TASK : START_AGENT_REFUSAL.NO_SOURCE,
      );

      if (sideRefused !== undefined) return agentToolRejected(sideRefused);

      const branchless =
        from === undefined
          ? yield* branchNeededRefusal(caller, taskId, asked.success.branch, "Not started")
          : undefined;

      if (branchless !== undefined) {
        const before = yield* startedBefore(call, userId);

        return Option.isSome(before) ? before.value : agentToolRejected(branchless);
      }

      const landing = from === undefined ? undefined : yield* sourceLanding(caller, from, taskId);

      if (landing !== undefined && Result.isFailure(landing)) {
        return agentToolRejected(landing.failure);
      }

      let managerDefaultModel: string | undefined;

      if (calling?.kind === AGENT_KIND.MANAGER) {
        const workspaceId = callerWorkspaceId(caller);

        if (asked.success.model !== undefined) {
          const preferences = yield* readMemberPreferences(userId, workspaceId);

          const managersPickModel =
            preferences?.preferences.managersPickModel ?? APP_SETTING_DEFAULTS.managersPickModel;

          if (!managersPickModel) {
            const defaultChoice = yield* accountModelChoices(userId, workspaceId).pipe(
              Effect.map((choices) => choices.defaultChoice),
              Effect.catch(() => Effect.succeed(preferences?.agent)),
            );

            if (defaultChoice !== undefined && asked.success.model !== defaultChoice.model) {
              return agentToolRejected(managersPickModelRefusal(defaultChoice, "Not started"));
            }
          }
        } else if (landing === undefined) {
          managerDefaultModel = yield* accountModelChoices(userId, workspaceId).pipe(
            Effect.map((choices) => choices.defaultChoice.model),
            Effect.catch(() => Effect.succeed(undefined)),
          );
        }
      }

      const modeRefused = startModeRefusal(
        choice?.model ?? landing?.success.model ?? managerDefaultModel,
        permissionMode,
        asked.success.permissionMode === undefined,
      );

      if (modeRefused !== undefined) return agentToolRejected(modeRefused);

      const images =
        asked.success.images === undefined
          ? Result.succeed([])
          : yield* forwardedImages(forwarderOf(caller), asked.success.images);

      if (Result.isFailure(images)) {
        return agentToolRejected(`Not started: ${forwardedImageRefusalWords(images.failure)}`);
      }

      const runsOn = yield* runsOnOfStart(userId, runsOnAsked);

      if (Result.isFailure(runsOn)) return agentToolRejected(runsOn.failure);
      const place: StartWhere = landing?.success.place ?? { taskId };

      const note =
        calling === undefined ? asked.success.note : startedByNote(calling, asked.success.note);

      const cause = yield* causeOfCall(calling, asked.success.fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(cause.failure);

      const started = yield* startAgent(Effect.succeed(agentSessions), userId, {
        ...place,
        idempotencyKey: call.clientKey,
        choice,
        prompt,
        note,
        attachments: images.success,
        title: asked.success.title,
        branch: asked.success.branch,
        from,
        archivesSource: archiverOf(caller, CONTINUED_ARCHIVE_REASON),
        runsOn: runsOn.success,
        permissionMode,
        summaryModel: call.summaryModel,
        byTool: true,
        cause: cause.success,
        ...(calling === undefined
          ? undefined
          : { noteHeading: START_NOTE_HEADING.AGENT, startedBy: calling }),
        automationRunId:
          place.taskId === ownTask && calling !== undefined
            ? yield* runOfCaller(calling)
            : undefined,
      }).pipe(Effect.result);

      if (Result.isFailure(started)) {
        const refusal = started.failure;

        if (refusal instanceof ModelChoiceRefused) {
          return agentToolRejected(
            refusal.unrunnable !== undefined
              ? unrunnableRefusal(refusal.unrunnable, refusal.offered)
              : asked.success.model === undefined && choice !== undefined
                ? ownChoiceRefusal(choice, refusal.offered)
                : choiceRefusal(choice, refusal.offered),
          );
        }

        return agentToolRejected(startFromRefusalWords(refusal, from));
      }

      const { agent, folderFallback } = started.success;

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: yield* startedReading(agent, yield* offeredModels, caller),
        ...earlierContinuations(landing?.success.continuedBy, agent.id),
        ...(folderFallback === undefined
          ? undefined
          : {
              notice: folderFallbackWords(
                folderFallback,
                userId === agent.userId ? folderFallback.name : undefined,
              ),
            }),
      };
    }),
  );
}

function archiverOf(caller: AgentCaller, reason: string | undefined): StoredArchive {
  const why = reason === undefined ? undefined : { reason };

  if (caller.kind === AGENT_CALLER.MEMBER) {
    return { by: AGENT_ARCHIVER.MEMBER, userId: caller.userId, ...why };
  }

  return {
    by: AGENT_ARCHIVER.AGENT,
    userId: caller.agent.userId,
    agentId: caller.agent.id,
    agentName: agentName(caller.agent),
    ...why,
  };
}

export function taskStandingOf(
  task: Pick<TaskSummary, "number" | "status" | "priority" | "assignee" | "manager">,
  naming: {
    readonly step: string;
    readonly name: string;
    readonly managers: ReadonlySet<string> | undefined;
  },
) {
  return {
    key: task.number === undefined ? null : taskKey(naming.name, task.number),
    status: task.status ?? null,
    priority: task.priority ?? null,
    assignee: assigneeMentionOf(task, naming.step),
    manager: managerMentionOf(task, naming.step, naming.managers),
  };
}

interface TaskUpdateAnswered {
  readonly already: boolean;
  readonly section: TaskSectionReading | null | undefined;
  readonly parentNamed: boolean;
  readonly blocksNamed: boolean;
}

export function answerableManagersOf(
  caller: AgentCaller,
  tasks: readonly Pick<TaskSummary, "manager">[],
) {
  return answerableManagers(callerAgent(caller), tasks);
}

export const taskUpdateAnswer = (
  caller: AgentCaller,
  task: StoredTask["task"],
  { already, section, parentNamed, blocksNamed }: TaskUpdateAnswered,
) =>
  Effect.gen(function* () {
    const userId = callerUserId(caller);
    const { step, name } = yield* workspaceNamingOf(userId, task.workspaceId);
    const managers = yield* answerableManagersOf(caller, [task]);
    const reach = answerReachOf(callerAgent(caller));
    const blocks = blocksNamed ? yield* taskBlockReadingsNow(userId, task.id, reach) : undefined;

    const answer: WireRecord = {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      task: {
        id: task.id,
        ...taskStandingOf(task, { step, name, managers }),
        name: task.name,
        repository: task.repository,
        pinned: task.pinnedAt !== undefined,
        ...(section === undefined
          ? undefined
          : { section: section === null ? null : { ...section } }),
        ...(parentNamed ? { parentTaskId: task.parentTaskId ?? null } : undefined),
        ...blocks,
      },
      already,
    };

    return answer;
  });

interface TaskSectionReading {
  readonly id: string;
  readonly title: string;
}

const sectionAsked = (
  userId: string,
  workspaceId: string,
  taskId: string,
  sectionId: string | null,
) =>
  Effect.map(listTaskSections(userId), (kept) => {
    const section =
      sectionId === null
        ? null
        : kept.sections.find((each) => each.id === sectionId && each.workspaceId === workspaceId);

    if (section === undefined) return Result.fail(UPDATE_TASK_REFUSAL.NO_SECTION);
    const standing = kept.entries.find((entry) => entry.taskId === taskId)?.sectionId ?? null;

    return Result.succeed({
      section: section === null ? null : { id: section.id, title: section.title },
      stands: standing === sectionId,
    });
  });

function changesStand(stored: StoredTask, changes: TaskChanges): boolean {
  const { task } = stored;

  return (
    (changes.name === undefined || changes.name === task.name) &&
    (changes.repository === undefined || changes.repository === task.repository) &&
    (changes.githubAccess === undefined || changes.githubAccess === stored.githubAccess) &&
    (changes.pinned === undefined || changes.pinned === (task.pinnedAt !== undefined)) &&
    (changes.status === undefined || changes.status === task.status) &&
    (changes.priority === undefined || changes.priority === task.priority) &&
    (changes.assigneeId === undefined || changes.assigneeId === (task.assignee?.userId ?? null)) &&
    (changes.managerAgentId === undefined ||
      changes.managerAgentId === (task.manager?.agentId ?? null))
  );
}

export function repositoryRefusalWords(refusal: HostedRefusal): string {
  if (refusal.error === HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE) {
    return UPDATE_TASK_REFUSAL.NOT_REACHABLE;
  }

  return refusal.error === HOSTED_API_ERROR.GITHUB_UNANSWERED
    ? UPDATE_TASK_REFUSAL.GITHUB_UNANSWERED
    : AGENT_TOOL_REFUSAL.STORE;
}

function switchRefusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.LOCAL_AGENT_REFUSED:
      return UPDATE_AGENT_REFUSAL.SWITCH_MAC;
    case HOSTED_API_ERROR.NOT_FOUND:
      return AGENT_TOOL_REFUSAL.NO_AGENT;
    case HOSTED_API_ERROR.AGENT_NOT_READY:
      return UPDATE_AGENT_REFUSAL.SWITCH_BUSY;
    case HOSTED_API_ERROR.PERMISSION_MODE_REFUSED:
      return UPDATE_AGENT_REFUSAL.SWITCH_MODE;
    case HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING:
      return withReset(UPDATE_AGENT_REFUSAL.SWITCH_NO_PAYER, refusal);
    default:
      return UPDATE_AGENT_REFUSAL.SWITCH_UNAVAILABLE;
  }
}

function choiceWriteRejected(
  failure: StoreFailure | ChoiceOffHarness | ChoiceRefused | HostedRefusal,
): Effect.Effect<WireRecord, StoreFailure> {
  if (failure instanceof ChoiceOffHarness) {
    return Effect.succeed(agentToolRejected(`${UPDATE_CHOICE_LEAD}: ${CHOICE_OFF_HARNESS_WORDS}`));
  }

  if (failure instanceof ChoiceRefused) {
    return Effect.succeed(
      agentToolRejected(
        `${UPDATE_CHOICE_LEAD}: ${runtimeChoiceRefusalWords(failure.runtime, failure.refusal)}`,
      ),
    );
  }

  return "_tag" in failure
    ? Effect.fail(failure)
    : Effect.succeed(agentToolRejected(switchRefusalWords(failure)));
}

interface ChangeRefusable {
  readonly assigneeNamed: boolean;
  readonly managerNamed: boolean;
}

function invalidChangeWords({ assigneeNamed, managerNamed }: ChangeRefusable): string {
  if (managerNamed && assigneeNamed) return UPDATE_TASK_REFUSAL.NOT_MEMBER_OR_MANAGER;

  return managerNamed ? UPDATE_TASK_REFUSAL.NOT_MANAGER : UPDATE_TASK_REFUSAL.NOT_MEMBER;
}

function changeRefusalWords(refusal: HostedRefusal, named: ChangeRefusable): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return UPDATE_TASK_REFUSAL.NO_TASK;
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return invalidChangeWords(named);
    case HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED:
      return UPDATE_TASK_REFUSAL.TREE_REPOSITORY;
    default:
      return repositoryRefusalWords(refusal);
  }
}

export function runUpdateTask(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readTaskUpdate(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(UPDATE_TASK_REFUSAL.UNREADABLE));
  }

  const {
    taskId: taskRef,
    sectionId,
    assignee,
    manager,
    archived,
    parentTaskId: parentRef,
    blockedBy,
    blocks,
    ...named
  } = asked.success;

  if (archived !== undefined) {
    return Effect.succeed(agentToolRejected(UPDATE_TASK_REFUSAL.ARCHIVED));
  }

  const blockChanges = { ...(blockedBy && { blockedBy }), ...(blocks && { blocks }) };

  const assigneeId =
    assignee === undefined ? undefined : assignee === null ? null : assigneeIdOf(assignee);

  if (assignee !== undefined && assigneeId === undefined) {
    return Effect.succeed(agentToolRejected(UPDATE_TASK_REFUSAL.NOT_MEMBER));
  }

  const managerAgentId =
    manager === undefined ? undefined : manager === null ? null : managerIdOf(manager);

  if (manager !== undefined && managerAgentId === undefined) {
    return Effect.succeed(agentToolRejected(UPDATE_TASK_REFUSAL.NOT_MANAGER));
  }

  const changes = {
    ...named,
    ...(assigneeId === undefined ? undefined : { assigneeId }),
    ...(managerAgentId === undefined ? undefined : { managerAgentId }),
  };

  const refusable = {
    assigneeNamed: Predicate.isString(assigneeId),
    managerNamed: Predicate.isString(managerAgentId),
  };

  if (
    Object.keys(changes).length === 0 &&
    sectionId === undefined &&
    parentRef === undefined &&
    !blockChangesNamed(blockChanges)
  ) {
    return Effect.succeed(agentToolRejected(UPDATE_TASK_REFUSAL.UNREADABLE));
  }

  const { caller } = call;

  return orStoreRefusal(
    Effect.gen(function* () {
      const userId = callerUserId(caller);
      const workspace = yield* callerWorkspace(caller);

      if (Option.isNone(workspace)) return agentToolRejected(UPDATE_TASK_REFUSAL.NO_TASK);

      const taskNamed = yield* taskIdOfInput(userId, workspace.value, UPDATE_TASK_ID, taskRef);

      if (Result.isFailure(taskNamed)) return agentToolRejected(taskNamed.failure);
      const taskId = taskNamed.success;

      const parentNamed = Predicate.isString(parentRef)
        ? yield* taskIdOfInput(userId, workspace.value, UPDATE_TASK_PARENT, parentRef)
        : Result.succeed(parentRef);

      if (Result.isFailure(parentNamed)) return agentToolRejected(parentNamed.failure);
      const parentTaskId = parentNamed.success;
      const read = yield* readTask(userId, taskId);

      if (Option.isNone(read) || read.value.task.workspaceId !== workspace.value) {
        return agentToolRejected(UPDATE_TASK_REFUSAL.NO_TASK);
      }

      const sideRefused = yield* taskWriteRefusal(
        answerReachOf(callerAgent(caller)),
        userId,
        taskId,
        UPDATE_TASK_REFUSAL.NO_TASK,
      );

      if (sideRefused !== undefined) return agentToolRejected(sideRefused);

      const placing =
        sectionId === undefined
          ? undefined
          : yield* sectionAsked(userId, workspace.value, taskId, sectionId);

      if (placing !== undefined && Result.isFailure(placing)) {
        return agentToolRejected(placing.failure);
      }

      const blocking = blockChangesNamed(blockChanges)
        ? yield* blockWritesAsked(userId, workspace.value, taskId, blockChanges)
        : undefined;

      if (blocking !== undefined && Result.isFailure(blocking)) {
        return agentToolRejected(blocking.failure);
      }

      const confirmed =
        Object.keys(changes).length === 0
          ? undefined
          : yield* Effect.result(
              taskChangeAsked(userId, taskId, { ...changes, assignsMover: false }),
            );

      if (confirmed !== undefined && Result.isFailure(confirmed)) {
        return agentToolRejected(changeRefusalWords(confirmed.failure, refusable));
      }

      const stands =
        changesStand(read.value, confirmed?.success.changes ?? {}) &&
        (placing?.success.stands ?? true);

      const locking = [
        ...(blocking === undefined ? [] : tasksOfWrites(blocking.success)),
        ...(Predicate.isString(parentTaskId) ? [taskId, parentTaskId] : []),
      ];

      const writing = Effect.gen(function* () {
        if (locking.length > 0) yield* lockTasksForBlocks(userId, locking);

        const updated =
          confirmed === undefined
            ? undefined
            : yield* taskChangeWritten(
                userId,
                taskId,
                confirmed.success,
                archiverOf(caller, undefined),
              ).pipe(
                Effect.mapError(
                  (refusal) =>
                    new TaskChangeRefused({ words: changeRefusalWords(refusal, refusable) }),
                ),
              );

        if (updated !== undefined && Option.isNone(updated)) {
          return yield* new TaskChangeRefused({ words: UPDATE_TASK_REFUSAL.NO_TASK });
        }

        if (placing !== undefined && !placing.success.stands) {
          const placed = yield* writeTaskSections(userId, {
            kind: TASK_SECTION_WRITE.PLACE,
            taskId,
            sectionId: placing.success.section?.id ?? null,
          });

          if (Option.isNone(placed)) {
            return yield* new TaskChangeRefused({ words: UPDATE_TASK_REFUSAL.NO_SECTION });
          }
        }

        const parented =
          parentTaskId === undefined
            ? undefined
            : yield* setTaskParent(userId, taskId, parentTaskId);

        if (parented !== undefined && Option.isNone(parented)) {
          return yield* new TaskChangeRefused({ words: UPDATE_TASK_REFUSAL.NO_TASK });
        }

        const blocksChanged =
          blocking === undefined ? false : yield* writeTaskBlocks(userId, blocking.success);

        return {
          updated: updated?.value,
          task: parented?.value.task ?? updated?.value.task ?? read.value.task,
          parentChanged: parented?.value.txid !== undefined,
          blocksChanged,
        };
      });

      const changed = yield* Effect.flatMap(SqlClient.SqlClient, (client) =>
        client.withTransaction(writing),
      ).pipe(
        Effect.map((written) => Result.succeed(written)),
        Effect.catchTags({
          TaskChangeRefused: ({ words }) => Effect.succeed(Result.fail(words)),
          TaskBlockRefused: ({ words }) => Effect.succeed(Result.fail(words)),
          TaskParentUnreached: () => Effect.succeed(Result.fail(UPDATE_TASK_REFUSAL.NO_PARENT)),
          TaskParentRepositoryDiffers: () =>
            Effect.succeed(Result.fail(UPDATE_TASK_REFUSAL.PARENT_REPOSITORY)),
          TaskParentCycle: () => Effect.succeed(Result.fail(UPDATE_TASK_REFUSAL.PARENT_CYCLE)),
        }),
      );

      if (Result.isFailure(changed)) return agentToolRejected(changed.failure);
      const { updated, task, parentChanged, blocksChanged } = changed.success;

      if (updated !== undefined)
        yield* taskChangeSettled(deploymentSandboxDeletes, userId, updated);

      return yield* taskUpdateAnswer(caller, task, {
        already: stands && !parentChanged && !blocksChanged,
        section: placing?.success.section,
        parentNamed: parentTaskId !== undefined,
        blocksNamed: blocking !== undefined,
      });
    }),
  );
}

function stopRefusalWords(refusal: HostedRefusal): string {
  if (refusal.error === HOSTED_API_ERROR.NOT_FOUND) return AGENT_TOOL_REFUSAL.NO_AGENT;

  if (refusal.error === HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE) {
    return STOP_AGENT_REFUSAL.NATIVE_NOT_HERE;
  }

  return STOP_AGENT_REFUSAL.UNAVAILABLE;
}

function stopStands(turn: AgentLatestTurn | undefined): boolean {
  return (
    turn !== undefined && RUNNING_TURN_STATUSES.has(turn.status) && turn.cancelRequestedAt !== null
  );
}

const stopOf = (call: AgentCall, agent: Agent) =>
  Effect.gen(function* () {
    const { caller, clientKey: key } = call;

    const earlier = yield* hostedStoreOrUnavailable(
      turnStoppedUnderReached(agent.conversationId, key),
    );

    const before = (yield* turnStandingsOf([agent.conversationId]))(agent.conversationId);
    const by = callerAgent(caller)?.id;

    const canceled = earlier
      ? false
      : yield* stoppedAgent(call.writer, callerUserId(caller), agent, {
          key,
          ...(by === undefined ? undefined : { by }),
        });

    const after = (yield* turnStandingsOf([agent.conversationId], [agent]))(agent.conversationId);

    const status = statusOfStanding(agent, after, yield* Clock.currentTimeMillis);

    const standing = stopStands(before.turn) && after.turn?.id === before.turn?.id;

    return { stopped: earlier || canceled || standing, status };
  });

export function runStopAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readAgentRef(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(STOP_AGENT_REFUSAL.UNREADABLE));
  }

  const { agentId } = asked.success;
  const { caller } = call;

  if (agentId === callerAgent(caller)?.id) {
    return Effect.succeed(agentToolRejected(STOP_AGENT_REFUSAL.SELF));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const found = yield* writableAgentOf(caller, agentId);

      if (Result.isFailure(found)) return agentToolRejected(found.failure);
      const { agent, task } = found.success;
      const stop = yield* Effect.result(stopOf(call, agent));

      if (Result.isFailure(stop)) {
        return agentToolRejected(stopRefusalWords(stop.failure));
      }

      const { stopped, status } = stop.success;

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: {
          id: agent.id,
          title: agent.title ?? agent.model,
          ...taskAnswer(task),
          status,
        },
        stopped,
      };
    }),
  );
}

class TaskChangeRefused extends Data.TaggedError("TaskChangeRefused")<{ readonly words: string }> {}

function archiveRefusalWords(refusal: HostedRefusal): string {
  if (refusal.error === HOSTED_API_ERROR.NOT_FOUND) return AGENT_TOOL_REFUSAL.NO_AGENT;

  if (refusal.error === HOSTED_API_ERROR.AGENT_NOT_READY) return ARCHIVE_AGENT_REFUSAL.NOT_READY;

  if (refusal.error === HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE) {
    return ARCHIVE_AGENT_REFUSAL.NATIVE_NOT_HERE;
  }

  return ARCHIVE_AGENT_REFUSAL.UNAVAILABLE;
}

function archiveAnswer(agent: Agent, task: AgentTaskReading): WireRecord {
  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    agent: {
      id: agent.id,
      title: agent.title ?? agent.model,
      ...taskAnswer(task),
      archived: agent.archivedAt !== null,
    },
  };
}

const archiveOrBringBack = (
  call: AgentCall,
  agentId: string,
  archived: boolean,
  reason: string | undefined,
) =>
  orStoreRefusal(
    Effect.gen(function* () {
      const { caller } = call;
      const found = yield* writableAgentOf(caller, agentId);

      if (Result.isFailure(found)) return agentToolRejected(found.failure);
      const { agent, task } = found.success;

      if (archived && isChiefOfStaff(agent)) {
        return agentToolRejected(ARCHIVE_AGENT_REFUSAL.CHIEF_OF_STAFF);
      }

      const written = yield* Effect.result(
        archivedAgent(
          deploymentSandboxDeletes,
          call.writer,
          callerUserId(caller),
          agent,
          archived,
          archiverOf(caller, reason),
        ),
      );

      if (Result.isFailure(written)) {
        return agentToolRejected(archiveRefusalWords(written.failure));
      }

      if (Option.isNone(written.success)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);

      return archiveAnswer(written.success.value.agent, task);
    }),
  );

export function runArchiveAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readArchiveAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(ARCHIVE_AGENT_REFUSAL.UNREADABLE));
  }

  const { agentId, reason } = asked.success;

  if (agentId === callerAgent(call.caller)?.id) {
    return Effect.succeed(agentToolRejected(ARCHIVE_AGENT_REFUSAL.SELF));
  }

  return archiveOrBringBack(call, agentId, true, reason);
}

export function runUnarchiveAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readAgentRef(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(ARCHIVE_AGENT_REFUSAL.UNREADABLE_UNARCHIVE));
  }

  return archiveOrBringBack(call, asked.success.agentId, false, undefined);
}

export function runUpdateAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readUpdateAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(UPDATE_AGENT_REFUSAL.UNREADABLE));
  }

  const { agentId, title, model, effort, contextWindow, pinned, disabledServers, face } =
    asked.success;

  const { instructions } = asked.success;
  const { caller } = call;

  return orStoreRefusal(
    Effect.gen(function* () {
      const found = yield* writableAgentOf(caller, agentId);

      if (Result.isFailure(found)) return agentToolRejected(found.failure);
      const { task } = found.success;

      if (title !== undefined && isChiefOfStaff(found.success.agent)) {
        return agentToolRejected(UPDATE_AGENT_REFUSAL.CHIEF_OF_STAFF_NAME);
      }

      if (
        (face !== undefined || instructions !== undefined) &&
        found.success.agent.kind !== AGENT_KIND.MANAGER
      ) {
        return agentToolRejected(UPDATE_AGENT_REFUSAL.NOT_A_MANAGER);
      }

      const choices = yield* Effect.result(
        accountModelChoices(callerUserId(caller), found.success.agent.organizationId, true),
      );

      if (Result.isFailure(choices)) return agentToolRejected(UPDATE_AGENT_REFUSAL.UNAVAILABLE);
      const { offered, defaultChoice } = choices.success;

      if (
        callerAgent(caller)?.kind === AGENT_KIND.MANAGER &&
        model !== undefined &&
        model !== found.success.agent.model &&
        model !== defaultChoice.model
      ) {
        const preferences = yield* readMemberPreferences(
          callerUserId(caller),
          found.success.agent.organizationId,
        );

        const managersPickModel =
          preferences?.preferences.managersPickModel ?? APP_SETTING_DEFAULTS.managersPickModel;

        if (!managersPickModel) {
          return agentToolRejected(managersPickModelRefusal(defaultChoice, UPDATE_CHOICE_LEAD));
        }
      }

      const asked =
        model === undefined || effort === undefined
          ? undefined
          : { model, effort, ...(contextWindow === undefined ? undefined : { contextWindow }) };

      const routeRead =
        asked === undefined
          ? undefined
          : yield* Effect.result(choiceRouteOf(found.success.agent, asked));

      if (routeRead !== undefined && Result.isFailure(routeRead)) {
        const { failure } = routeRead;

        if (!(failure instanceof ChoiceRefused)) return yield* Effect.fail(failure);

        return agentToolRejected(
          `${UPDATE_CHOICE_LEAD}: ${runtimeChoiceRefusalWords(failure.runtime, failure.refusal)}`,
        );
      }

      const route = routeRead === undefined ? undefined : routeRead.success;
      const accepted = asked === undefined ? undefined : validateModelChoice(offered, asked);

      if (asked !== undefined && accepted !== undefined && Result.isFailure(accepted)) {
        return agentToolRejected(choiceRefusal(asked, offered, UPDATE_CHOICE_LEAD));
      }

      const windowRefused =
        asked === undefined
          ? undefined
          : contextWindowRefusal(
              asked,
              runtimeModels(
                offered,
                route?.runtime,
                route?.kind === CHOICE_ROUTE.PICK ? route.payer : undefined,
              ),
            );

      if (windowRefused !== undefined) {
        return agentToolRejected(`${UPDATE_CHOICE_LEAD}: ${windowRefused}`);
      }

      const choice = accepted === undefined ? undefined : Result.getOrUndefined(accepted);
      const member = callerUserId(caller);

      const changes = { title, pinned, disabledServers, face, instructions };

      const chosen = yield* Effect.result(
        choice === undefined
          ? changedAgent(member, found.success.agent, changes)
          : agentChoiceWritten(member, found.success.agent, choice, changes),
      );

      if (Result.isFailure(chosen)) return yield* choiceWriteRejected(chosen.failure);
      const written = chosen.success;

      if (Option.isNone(written)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);
      const { agent } = written.value;

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: {
          id: agent.id,
          title: agent.title ?? agent.model,
          model: agent.model,
          modelName: modelLabel(agent.model, offered),
          effort: agent.effort,
          contextWindow: agent.contextWindow,
          disabledServers: [...agent.disabledServers],
          ...taskAnswer(task),
          archived: agent.archivedAt !== null,
          ...(pinned === undefined ? undefined : { pinned }),
          ...(face === undefined
            ? undefined
            : { face: agent.face == null ? null : { ...agent.face } }),
          ...(instructions === undefined ? undefined : { instructions: agent.instructions ?? "" }),
        },
      };
    }),
  );
}

export function runListTasks(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const { caller } = call;
  const asked = readTasksAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(AGENT_TOOL_REFUSAL.UNREADABLE_TASKS));
  }

  const asksWords = asked.success.nameContains;
  const words = asksWords === undefined ? undefined : taskSearchWordsOf(asksWords);

  const repository = asked.success.repository?.toLowerCase();
  const managerAsked = asked.success.manager;

  const managerId =
    managerAsked === undefined || managerAsked === null ? managerAsked : managerIdOf(managerAsked);

  if (managerId === undefined && managerAsked !== undefined) {
    return Effect.succeed(agentToolRejected(AGENT_TOOL_REFUSAL.UNREADABLE_TASKS));
  }

  const offset = asked.success.offset ?? 0;
  const assigned = asked.success.assignee;
  const statusAsked = asked.success.status;
  const statuses = statusAsked === undefined ? undefined : new Set([statusAsked].flat());

  const assigneeId =
    assigned === undefined || assigned === null ? assigned : assigneeIdOf(assigned);

  if (assigned !== undefined && assigned !== null && assigneeId === undefined) {
    return Effect.succeed(agentToolRejected(AGENT_TOOL_REFUSAL.UNREADABLE_TASKS));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(caller);

      if (Option.isNone(workspace)) {
        return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      }

      const userId = callerUserId(caller);
      const listed = yield* listTasks(userId, workspace.value);
      const reach = answerReachOf(callerAgent(caller));

      const answerable = yield* answerableTaskIds(
        reach,
        userId,
        listed.map((task) => task.id),
      );

      const matching = listed.filter(
        (task) =>
          answerable.has(task.id) &&
          (words === undefined || taskHoldsEachWord(task, words)) &&
          (repository === undefined || task.repository?.toLowerCase() === repository) &&
          (managerId === undefined || (task.manager?.agentId ?? null) === managerId) &&
          (statuses === undefined || (task.status !== undefined && statuses.has(task.status))) &&
          (assigned === undefined || (task.assignee?.userId ?? null) === assigneeId),
      );

      const kept = yield* listTaskSections(userId);
      const sections = kept.sections.filter((section) => section.workspaceId === workspace.value);
      const shelved = new Set(sections.map((section) => section.id));

      const sectionOf = new Map(
        kept.entries
          .filter((entry) => shelved.has(entry.sectionId))
          .map((entry) => [entry.taskId, entry.sectionId]),
      );

      const { step, name } = yield* workspaceNamingOf(userId, workspace.value);
      const page = matching.slice(offset, offset + TASKS_LIST_LIMIT);

      const followers = yield* followerReadingsOf(
        userId,
        page.map((task) => task.id),
      );

      const managers = yield* answerableManagersOf(caller, page);

      const tasks = page.map((task) => ({
        id: task.id,
        ...taskStandingOf(task, { step, name, managers }),
        name: task.name,
        repository: task.repository ?? null,
        startedBy: task.createdBy?.name ?? null,
        ...isYourTaskOf(caller, task.id),
        sectionId: sectionOf.get(task.id) ?? null,
        followers: (followers.get(task.id) ?? []).map((follower) => ({ ...follower })),
      }));

      const next = offset + TASKS_LIST_LIMIT;

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        tasks,
        nextOffset: next < matching.length ? next : null,
        total: matching.length,
        sections: sections.map((section) => ({ id: section.id, title: section.title })),
      };
    }),
  );
}

const contextWindowsListed = (windows: ContextWindows | undefined) =>
  windows === undefined
    ? []
    : [
        { window: CONTEXT_WINDOW.STANDARD, tokens: windows.standardTokens },
        {
          window: CONTEXT_WINDOW.LONG,
          tokens: windows.longTokens,
          ...(windows.longInputPriceFactor === undefined
            ? undefined
            : { inputPriceFactor: windows.longInputPriceFactor }),
          ...(windows.longOutputPriceFactor === undefined
            ? undefined
            : { outputPriceFactor: windows.longOutputPriceFactor }),
        },
      ];

const modelsListed = (
  userId: string,
  workspaceId: string,
  route: NativeRoute | undefined,
  persistent = false,
) =>
  Effect.gen(function* () {
    const read = yield* Effect.result(accountModelPayers(userId, workspaceId, persistent));

    if (Result.isFailure(read)) return agentToolRejected(LIST_MODELS_REFUSAL.UNAVAILABLE);
    const { choices, payers } = read.success;
    const { offered, defaultChoice } = choices;
    const now = yield* Clock.currentTimeMillis;

    const macs = pickableMacs(yield* macOffers(userId)).filter(
      (mac) => mac.setup === undefined && (mac.seenAt ?? 0) >= now - MAC_PRESENCE.FRESH_MS,
    );

    const runnable = offered.filter(
      (model) =>
        model.credentialMissing !== true ||
        macs.some((mac) => mac.providers.includes(model.provider)),
    );

    const listed = runtimeModels(runnable, route?.runtime, route?.payer);

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      models: listed.map((model) => ({
        id: model.id,
        name: modelLabel(model.id, offered),
        efforts: [...model.efforts],
        contextWindows: contextWindowsListed(model.contextWindows),
        payers: [...modelPayerKinds(model, payers.get(model.provider) ?? [])],
      })),
      default: {
        model: defaultChoice.model,
        modelName: modelLabel(defaultChoice.model, offered),
        effort: defaultChoice.effort,
        contextWindow:
          contextWindowsOf(listed, defaultChoice.model) === undefined
            ? null
            : windowOf(listed, defaultChoice),
        offered: Result.isSuccess(validateModelChoice(listed, defaultChoice)),
      },
    };
  });

export function runListModels(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readListModelsAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(LIST_MODELS_REFUSAL.UNREADABLE));
  }

  const { agentId } = asked.success;
  const { caller } = call;

  return orStoreRefusal(
    Effect.gen(function* () {
      let route: NativeRoute | undefined;

      if (agentId !== undefined) {
        const found = yield* workspaceAgentOf(caller, agentId);

        if (Option.isNone(found)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);
        route = yield* agentRouteOf(found.value.agent);
      }

      return yield* modelsListed(callerUserId(caller), callerWorkspaceId(caller), route, true);
    }),
  );
}

export function runListMemberModels(
  userId: string,
  workspaceId: string,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  return orStoreRefusal(modelsListed(userId, workspaceId, undefined));
}

interface TextChunk {
  readonly text: string;
  readonly offset: number;
  readonly totalChars: number;
  readonly leftOutChars: number;
  readonly nextOffset: number | null;
}

export interface TextCut {
  readonly text: string;
  readonly leftOutChars: number;
}

export function cutOnLine(text: string, maximumChars: number): TextCut {
  if (text.length <= maximumChars) return { text, leftOutChars: 0 };
  const lineEnd = text.lastIndexOf("\n", maximumChars);
  const kept = text.slice(0, lineEnd > 0 ? lineEnd : maximumChars);

  return { text: kept, leftOutChars: text.length - kept.length };
}

export function textChunkFrom(text: string, offset: number, maximumChars: number): TextChunk {
  const totalChars = text.length;

  if (totalChars - offset <= maximumChars) {
    return { text: text.slice(offset), offset, totalChars, leftOutChars: 0, nextOffset: null };
  }

  const window = text.slice(offset, offset + maximumChars);
  const lineEnd = window.lastIndexOf("\n");
  const chunk = lineEnd === -1 ? wellFormedSoFar(window) : window.slice(0, lineEnd + 1);
  const nextOffset = offset + chunk.length;

  return { text: chunk, offset, totalChars, leftOutChars: totalChars - nextOffset, nextOffset };
}

type PageStanding =
  | {
      readonly task: { readonly id: string; readonly name: string | null };
      readonly isYourTask?: boolean;
    }
  | { readonly agent: { readonly id: string } }
  | Record<string, never>;

const pageStandingOf = (caller: AgentCaller, taskId: string) =>
  Effect.gen(function* () {
    if (!(yield* taskOfCallerWorkspace(caller, taskId))) return Option.none<PageStanding>();
    const userId = callerUserId(caller);
    const reach = answerReachOf(callerAgent(caller));

    if (!(yield* answerableTaskIds(reach, userId, [taskId])).has(taskId)) {
      return Option.none<PageStanding>();
    }

    const names = yield* taskNamesOf(userId, [taskId]);

    return Option.some<PageStanding>({
      task: { id: taskId, name: names.get(taskId)?.name ?? null },
      ...isYourTaskOf(caller, taskId),
    });
  });

const agentPageStandingOf = (caller: AgentCaller, agentId: string) =>
  Effect.map(
    answerableAgentOf(caller, agentId),
    Option.map((): PageStanding => ({ agent: { id: agentId } })),
  );

export function runReadPage(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readPageAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(READ_PAGE_REFUSAL.UNREADABLE));
  }

  const { caller } = call;

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(caller);

      if (Option.isNone(workspace)) {
        return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      }

      const userId = callerUserId(caller);
      const { pageId, version, offset = 0 } = asked.success;

      const found = yield* readPageById(
        userId,
        pageId,
        version === READ_PAGE_VERSION.NEWEST ? undefined : version,
      );

      if (Option.isNone(found)) return agentToolRejected(READ_PAGE_REFUSAL.NO_PAGE);
      const { workspaceId, home, page, newestVersion } = found.value;

      if (workspaceId !== workspace.value) return agentToolRejected(READ_PAGE_REFUSAL.NO_PAGE);

      const standing =
        home?.kind === PAGE_OWNER.TASK
          ? yield* pageStandingOf(caller, home.taskId)
          : home === null
            ? Option.some<PageStanding>({})
            : yield* agentPageStandingOf(caller, home.agentId);

      if (Option.isNone(standing)) return agentToolRejected(READ_PAGE_REFUSAL.NO_PAGE);

      const { text: html, ...place } = textChunkFrom(page.html, offset, READ_PAGE_CHARS);

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        page: {
          id: page.id,
          title: page.title,
          version: page.version,
          newestVersion,
          ...standing.value,
          html,
          ...place,
        },
      };
    }),
  );
}
