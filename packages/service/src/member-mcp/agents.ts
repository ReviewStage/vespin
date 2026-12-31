import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import type { AgentBrowserTab } from "@repo/features/agent-browser-tab-wire";
import { AGENT_QUEUE_BOUNDS, QUEUE_DELIVERY } from "@repo/features/agent-queue-wire";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  agentRewindRequestSchema,
  LISTED_AGENT_STATUS,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_READING_BOUNDS,
  managerChatReadingCursorSchema,
  managerChatReadingIdSchema,
  managerChatReadingLimitSchema,
} from "@repo/features/manager-chat-reading-wire";
import {
  managerMemberAddRequestSchema,
  managerServersSchema,
} from "@repo/features/manager-members-wire";
import { managerCreateRequestSchema } from "@repo/features/manager-wire";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { agentName } from "@repo/features/model-label";
import { modelChoiceSchema } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import {
  BROWSER_TAKEOVER_HOLD_MS,
  type BrowserUnsupported,
  handBackAgentBrowserTab,
  listAgentBrowserTabs,
  openAgentBrowserTab,
  takeOverAgentBrowserTab,
} from "../agents/agent-browser-tabs.js";
import {
  READ_AGENT_CHANGES_INPUT,
  READ_AGENT_CHANGES_WORDS,
  runReadAgentChanges,
} from "../agents/agent-changes-tool.js";
import {
  deletedStoppedAgent,
  resumedAgentSandbox,
  rewoundStoppedAgentById,
  warmedAgent,
} from "../agents/agent-lifecycle.js";
import {
  AGENT_TOOL_REFUSAL,
  type AgentCall,
  agentToolRejected,
  CODER_READ_AGENT_TOOL,
  callerUserId,
  LIST_AGENTS_TOOL,
  MEMBER_START_CHOICE_FIELDS,
  orStoreRefusal,
  queueRecord,
  READ_PAGE_CHARS,
  runArchiveAgent,
  runListAgents,
  runReadAgentStanding,
  runStartAgent,
  runStopAgent,
  runUnarchiveAgent,
  runUpdateAgent,
  START_AGENT_REFUSAL,
  START_AGENT_TOOL,
  START_LEAVES_TASK_WORDS,
  START_PAYER_WORDS,
  TRANSCRIPT_PAGE_WORDS,
  UPDATE_AGENT_TOOL,
  workspaceAgentOf,
} from "../agents/agent-tools.js";
import {
  READ_AGENT_TRANSCRIPT_INPUT,
  runReadAgentTranscript,
} from "../agents/agent-transcript-tool.js";
import { MESSAGE_AGENT_REFUSAL, messageRefusalWords } from "../agents/coder-host/agent-message.js";
import { chatOfLine } from "../agents/coder-host/manager-chat-line.js";
import { CREATE_MANAGER_TOOL, runCreateManager } from "../agents/coder-host/manager-create.js";
import { changedAgentQueue } from "../agents/coder-host/queue-change.js";
import { STEER_OUTCOME, steerMemberWords } from "../agents/coder-host/steer.js";
import { runListPortsShared, runMemberSharePort, SHARE_PORT_TOOL } from "../agents/port-tools.js";
import { TASK_REF_INPUT } from "../agents/task-ref.js";
import {
  COMPLETED_STATUS_WORDS,
  PAUSED_STATUS_WORDS,
  WORKSPACE_AGENTS_LIST_LIMIT,
} from "../agents/workspace-agents.js";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import { afterResponse } from "../http/after-response.js";
import type { HostedRefusal } from "../http/http-effect.js";
import { logStoreFailureAmong } from "../http/store-failure.js";
import { steerChatWords } from "../inbox/member-answer.js";
import { listWorkspaces } from "../live/reads/workspaces.js";
import { postChatReplyToSlack } from "../slack/slack-chat-mirror.js";
import { settledTaskRefusal } from "../tasks/task-finish.js";
import { readAcrossWorkspaces } from "./across-workspaces.js";
import { AdmittedMember } from "./admission.js";
import { MEMBER_MANAGER_CHAT_REFUSAL, readManagerChatOfMember } from "./manager-chat.js";
import {
  addManagerMemberAsMember,
  listManagerMembersAsMember,
  listManagerServersAsMember,
  managerMadePrivateAsMember,
  removeManagerMemberAsMember,
  setManagerServersAsMember,
} from "./manager-members.js";
import { workspaceOfAgent } from "./member-scope.js";
import { shownPicturesWords, transcriptWithin, withShownPictures } from "./shown-results.js";
import {
  ACROSS_WORKSPACES_REFUSAL,
  ADDITIVE,
  acrossWorkspacesWords,
  DESTRUCTIVE,
  IDEMPOTENT_CHANGE,
  listAsMember,
  listWriteAsMember,
  memberCaller,
  memberMcpTool,
  onMemberTask,
  READ_ONLY,
  readAsMember,
  TASK_WORKSPACE_INPUT,
  WORKSPACE_INPUT,
  WORKSPACE_SLUG,
  writeAsMember,
  writeOnMemberTask,
} from "./tool.js";
import {
  AGENT_WAIT,
  AGENT_WAIT_OUTCOME,
  FRESH_AGENT_CURSOR,
  runWaitForAgent,
  waitCursorBefore,
} from "./wait.js";

const ListAgentsInputSchema = Schema.Struct({
  workspace: Schema.optionalKey(
    describeWire(
      WORKSPACE_SLUG,
      "The workspace's slug; leave " +
        "it out to list every workspace the member belongs to in one answer, or with a taskId " +
        "that task's agents in whichever of them it stands in.",
    ),
  ),
  taskId: LIST_AGENTS_TOOL.inputSchema.fields.taskId,
  words: LIST_AGENTS_TOOL.inputSchema.fields.words,
  repository: LIST_AGENTS_TOOL.inputSchema.fields.repository,
  manager: LIST_AGENTS_TOOL.inputSchema.fields.manager,
  archived: LIST_AGENTS_TOOL.inputSchema.fields.archived,
  startedBy: LIST_AGENTS_TOOL.inputSchema.fields.startedBy,
  status: LIST_AGENTS_TOOL.inputSchema.fields.status,
  taskStatus: LIST_AGENTS_TOOL.inputSchema.fields.taskStatus,
  pullRequest: LIST_AGENTS_TOOL.inputSchema.fields.pullRequest,
  offset: LIST_AGENTS_TOOL.inputSchema.fields.offset,
});

const LIST_AGENTS_TASK_WORDS = {
  opening: "Not run",
  noTask: `Not run: the member can open no task with that id or key; ${MEMBER_MCP_TOOL.LIST_TASKS} names them.`,
} as const;

export const MEMBER_LIST_AGENTS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_AGENTS,
  description:
    `List the ${PRODUCT_NAME} agents (coding agents and Managers) of a workspace the member belongs to, on any task and ` +
    "started by any member: each with its id, its title (how the member sees it named), the " +
    "model and effort it runs on with the model's name to say it by, its status " +
    `(${Object.values(LISTED_AGENT_STATUS).join(", ")}; ${COMPLETED_STATUS_WORDS}, and ${PAUSED_STATUS_WORDS}) and why where it ` +
    "failed, its repository and the " +
    "branch its sandbox is on if a turn has ended, one line of what it last did and when " +
    "(lastActivityAt), a Manager's owns (the first line of its instructions), its task (id " +
    "and name; null for one the member cannot open), and whether it is archived; the newest started " +
    "first, or with words the Managers first and then the newest started, at most " +
    `${WORKSPACE_AGENTS_LIST_LIMIT} a page, with nextOffset where more stand, which offset ` +
    "reads the next page by. Pass words to search by words of an agent's title, its task's " +
    "name, its repository, or a Manager's instructions, a repository for one repository's agents, manager true for the " +
    "Managers alone, status for the agents at work now, paused, or idle, archived, startedBy, taskStatus, " +
    "or pullRequest to narrow it further, or " +
    `a taskId for one task's agents. ` +
    `${acrossWorkspacesWords("agents")} A taskId alone names its workspace. Failed covers a session that ` +
    "ended for good, which no message reaches again; an agent still running long after its " +
    "last activity may have lost its session.",
  input: ListAgentsInputSchema,
  annotations: READ_ONLY,
  run: ({ workspace, ...asked }) => {
    if (workspace !== undefined) {
      return listAsMember(workspace, (call) => runListAgents(call, asked));
    }

    if (asked.taskId !== undefined) {
      const { taskId } = asked;

      return onMemberTask({ taskId }, LIST_AGENTS_TASK_WORDS, (call, held) =>
        runListAgents(call, { ...asked, taskId: held }),
      );
    }

    if (asked.offset !== undefined) {
      return Effect.succeed(agentToolRejected(ACROSS_WORKSPACES_REFUSAL.OFFSET));
    }

    return Effect.gen(function* () {
      const member = yield* AdmittedMember;
      const workspaces = yield* listWorkspaces(member.userId);

      return yield* readAcrossWorkspaces(workspaces, "agents", (workspaceId) =>
        runListAgents(memberCaller(member, workspaceId), asked),
      );
    });
  },
});

const ReadAgentInputSchema = Schema.Struct({
  agentId: describeWire(wireUuidSchema, `The agent's id, from ${MEMBER_MCP_TOOL.LIST_AGENTS}.`),
  includeInstructions: CODER_READ_AGENT_TOOL.inputSchema.fields.includeInstructions,
  includePictures: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "false to leave out the pictures the agent showed, which can come to megabytes, where you " +
        "want only where it stands, such as its title or status; true or left out attaches them.",
    ),
  ),
});

export const MEMBER_READ_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.READ_AGENT,
  description:
    `Read one ${PRODUCT_NAME} agent, a coding agent or Manager the member can see, by its id, on any task and started by any ` +
    "member, in whichever of the member's workspaces it stands: what " +
    `${MEMBER_MCP_TOOL.LIST_AGENTS} says of it, and the messages waiting in its queue, each ` +
    "by its id, its words cut short, how many files go with it, and whether a member holds it, " +
    "with why the queue stands paused where it does. Pass includeInstructions: true to also " +
    "read a Manager's resolved standing instructions on agent.instructions (for example, before " +
    `editing them with ${MEMBER_MCP_TOOL.UPDATE_AGENT}). Read one to learn where an agent stands ` +
    `and whether it went quiet; ${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} reads what it said and ` +
    `did, ${MEMBER_MCP_TOOL.READ_MANAGER_CHAT} a Manager's chat as the member sees it, and ` +
    `${MEMBER_MCP_TOOL.READ_AGENT_CHANGES} a coding agent's branch and pull request. ` +
    `A status of ${COMPLETED_STATUS_WORDS}, and ${PAUSED_STATUS_WORDS}. ` +
    shownPicturesWords("in its whole transcript") +
    "Pass includePictures: false to leave them out when you only need where it stands. " +
    "It only reads: the agent is not told.",
  input: ReadAgentInputSchema,
  annotations: READ_ONLY,
  run: (asked) =>
    readAsMember(workspaceOfAgent(asked.agentId), AGENT_TOOL_REFUSAL.NO_AGENT, (call) =>
      Effect.flatMap(
        runReadAgentStanding(call, asked.agentId, asked.includeInstructions === true),
        (answer) =>
          withShownPictures(
            call,
            asked.agentId,
            asked.includePictures === false ? undefined : {},
            answer,
          ),
      ),
    ),
});

export const READ_AGENT_CHANGES_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.READ_AGENT_CHANGES,
  description: `Read what a coding agent the member can see published, by its id, ${READ_AGENT_CHANGES_WORDS}`,
  input: READ_AGENT_CHANGES_INPUT,
  annotations: READ_ONLY,
  run: (asked) =>
    readAsMember(workspaceOfAgent(asked.agentId), AGENT_TOOL_REFUSAL.NO_AGENT, (call) =>
      runReadAgentChanges(call, asked),
    ),
});

export const READ_AGENT_TRANSCRIPT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT,
  description:
    "Read the whole transcript of a coding agent or Manager the member can see, by its id, or of one of " +
    `its workers, page by page: ${TRANSCRIPT_PAGE_WORDS} Each line sent to it also carries ` +
    "its lineId, and each call its callId. Name a worker by the callId of the call that started it to page " +
    "through that worker's transcript instead; name a call by its messageId and callId to read " +
    "that one call whole, its input and its output or its error, which a page leaves out, each " +
    `cut on a line at ${READ_PAGE_CHARS} characters with how many were left out. ` +
    shownPicturesWords("on the agent's own page read, or by the call read") +
    `What a Manager said to the member reads as its chat with ${MEMBER_MCP_TOOL.READ_MANAGER_CHAT}. ` +
    "It only reads: the agent is not told.",
  input: READ_AGENT_TRANSCRIPT_INPUT,
  annotations: READ_ONLY,
  run: (asked) =>
    readAsMember(workspaceOfAgent(asked.agentId), AGENT_TOOL_REFUSAL.NO_AGENT, (call) =>
      Effect.flatMap(runReadAgentTranscript(call, asked), (answer) =>
        withShownPictures(call, asked.agentId, transcriptWithin(answer, asked), answer),
      ),
    ),
});

const WaitForAgentInputSchema = Schema.Struct({
  agentId: describeWire(
    wireUuidSchema,
    `The agent's id, as ${MEMBER_MCP_TOOL.LIST_AGENTS} or ${MEMBER_MCP_TOOL.START_AGENT} answered it.`,
  ),
  cursor: Schema.optionalKey(
    describeWire(
      Schema.String,
      `The cursor an earlier ${MEMBER_MCP_TOOL.WAIT_FOR_AGENT} answered, or the waitCursor ` +
        `${MEMBER_MCP_TOOL.MESSAGE_AGENT} (a queued message only where it was handed on), ` +
        `${MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE}, or ${MEMBER_MCP_TOOL.START_AGENT} answered, to wait for ` +
        "what changed since; leave it out to wait from where the agent stands now.",
    ),
  ),
});

export const WAIT_FOR_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.WAIT_FOR_AGENT,
  description:
    "Wait on a coding agent or Manager the member can see, by its id, rather than polling " +
    `${MEMBER_MCP_TOOL.READ_AGENT}: it holds up to ${AGENT_WAIT.HOLD_SECONDS} seconds and answers ` +
    `as soon as the agent's turn ends (outcome ${AGENT_WAIT_OUTCOME.ENDED}, whether it completed, ` +
    `failed, or was stopped) or it opens a new ask (outcome ${AGENT_WAIT_OUTCOME.ASKED}), else ` +
    `${AGENT_WAIT_OUTCOME.STILL_WORKING}. Without a cursor it answers at once where the agent is ` +
    "not at work or holds an open ask. Each answer says the agent's status and why where it " +
    "failed, latest (one line of what it last said or did), its open asks (each with its threadId " +
    `and askId, which ${MEMBER_MCP_TOOL.ANSWER_ASK} answers, but for a setup card, marked ` +
    "answerInApp, which the member settles in the app), and a cursor: call again with it " +
    "to go on waiting. Where a Manager's turn wrote in its chat, reply is that turn's newest " +
    `message, whole up to ${AGENT_WAIT.REPLY_CHARS} characters, with its id and, where it stands ` +
    `in a thread, its threadRoot, which ${MEMBER_MCP_TOOL.MESSAGE_AGENT} takes to answer there. ` +
    `${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} reads the whole of what it said, ` +
    `and ${MEMBER_MCP_TOOL.READ_MANAGER_CHAT} a Manager's chat. ` +
    "It only reads: the agent is not told.",
  input: WaitForAgentInputSchema,
  annotations: READ_ONLY,
  run: (asked) =>
    readAsMember(workspaceOfAgent(asked.agentId), AGENT_TOOL_REFUSAL.NO_AGENT, (call) =>
      runWaitForAgent(call, asked),
    ),
});

const ReadManagerChatInputSchema = Schema.Struct({
  agentId: describeWire(
    wireUuidSchema,
    `The Manager's id, as ${MEMBER_MCP_TOOL.LIST_AGENTS} answered it.`,
  ),
  threadRoot: Schema.optionalKey(
    describeWire(
      managerChatReadingIdSchema,
      "A message's id, to read the thread it stands in: its root and its replies, the newest " +
        "first; leave it out to read the chat's own messages.",
    ),
  ),
  cursor: Schema.optionalKey(
    describeWire(
      managerChatReadingCursorSchema,
      "The nextCursor a previous read answered, for the page before it.",
    ),
  ),
  limit: Schema.optionalKey(
    describeWire(
      managerChatReadingLimitSchema,
      `How many messages to read, 1 to ${MANAGER_CHAT_READING_BOUNDS.MAX_LIMIT}; ` +
        `${MANAGER_CHAT_READING_BOUNDS.DEFAULT_LIMIT} where left out.`,
    ),
  ),
});

export const READ_MANAGER_CHAT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.READ_MANAGER_CHAT,
  description:
    "Read a Manager's chat as the member sees it in the app, by the Manager's id: its messages, " +
    "the newest first, a page at a time, with nextCursor where older ones stand. Each message " +
    "has its id, whether the Manager wrote it (fromManager), who wrote it (the Manager by name, " +
    "`you` for the member, or another member by name, with fromUserId), its words, when it was " +
    "sent, how many files went with it, the answer a member's message carries, and on a " +
    "message of the chat itself, how many replies its thread holds. A message that asks the " +
    "member something carries ask: its Inbox threadId, whether it stands open, its askId while " +
    `it does, and the ask itself, which ${MEMBER_MCP_TOOL.ANSWER_ASK} answers; waitsOnYou says ` +
    "whether it waits on the member or on the teammate waitsOn names, and a settled one carries " +
    "its answer and who gave it. Pass threadRoot " +
    "to read one thread: its root, then its replies, the newest first. " +
    `${MEMBER_MCP_TOOL.MESSAGE_AGENT} writes to the chat, and with threadRoot in a thread. ` +
    "It only reads: the Manager is not told, and nothing is marked read.",
  input: ReadManagerChatInputSchema,
  annotations: READ_ONLY,
  run: ({ agentId, ...asked }) =>
    readAsMember(workspaceOfAgent(agentId), MEMBER_MANAGER_CHAT_REFUSAL.NO_MANAGER, (call) =>
      readManagerChatOfMember(callerUserId(call.caller), agentId, asked),
    ),
});

const StartAgentInputSchema = Schema.Struct({
  workspace: TASK_WORKSPACE_INPUT,
  taskId: describeWire(
    TASK_REF_INPUT,
    `The task to start the agent on, by the id ${MEMBER_MCP_TOOL.LIST_TASKS} answered, or by ` +
      "its key, such as ACME-42, whose prefix names its workspace; with from, the task of the " +
      "agent it starts from.",
  ),
  prompt: START_AGENT_TOOL.inputSchema.fields.prompt,
  note: START_AGENT_TOOL.inputSchema.fields.note,
  title: START_AGENT_TOOL.inputSchema.fields.title,
  repository: START_AGENT_TOOL.inputSchema.fields.repository,
  branch: START_AGENT_TOOL.inputSchema.fields.branch,
  ...MEMBER_START_CHOICE_FIELDS,
  from: START_AGENT_TOOL.inputSchema.fields.from,
});

type StartAgentInput = typeof StartAgentInputSchema.Type;

const startedAsMember = ({ workspace, ...asked }: StartAgentInput) =>
  writeOnMemberTask(
    { workspace, taskId: asked.taskId },
    { opening: "Not started", noTask: START_AGENT_REFUSAL.NO_SUCH_TASK },
    (call, taskId) =>
      Effect.map(runStartAgent(call, { ...asked, taskId }), (started) =>
        started.status === ACTION_RESULT_STATUS.ACCEPTED
          ? { ...started, waitCursor: FRESH_AGENT_CURSOR }
          : started,
      ),
  );

const MEMBER_START_AGENT_WORDS =
  "Start a new coding agent as the member, carrying their connected apps and MCP servers, or " +
  "on a teammate's Mac as that teammate, carrying theirs: on a task " +
  "they can open by its taskId, on the task's description itself with no prompt, or on the prompt " +
  "given in the description's place, with the note after either; make a task for it first with " +
  `${MEMBER_MCP_TOOL.CREATE_TASK}, or rather find the task that fits it first. ` +
  `${START_LEAVES_TASK_WORDS} ${START_PAYER_WORDS} ` +
  "This one call carries everything the agent is told as it starts, and the " +
  "agent sets to work on it at once. It works in the workspace's repositories, each on its default branch, or on " +
  "another of one of them named by repository and branch, which must already be on GitHub. " +
  "It runs on the model and effort " +
  "named, as the member is offered them, or with neither named on the member's default, " +
  `the same the app starts on; ${MEMBER_MCP_TOOL.LIST_MODELS} lists them. With from, it starts from another agent ` +
  "instead: continue an agent that failed, ended, or ran out of context with mode continue, " +
  "which hands it over and stops it, or fork one with mode fork at a messageId to try " +
  "another direction while it goes on. " +
  "It answers once the agent's session is open, which may take a minute or two.";

export const MEMBER_START_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.START_AGENT,
  description: MEMBER_START_AGENT_WORDS,
  input: StartAgentInputSchema,
  annotations: ADDITIVE,
  run: startedAsMember,
});

const {
  fromMessage: _fromMessage,
  propose: _proposeManager,
  ...MEMBER_CREATE_MANAGER_FIELDS
} = CREATE_MANAGER_TOOL.inputSchema.fields;

const CreateManagerInputSchema = Schema.Struct({
  workspace: WORKSPACE_INPUT,
  ...MEMBER_CREATE_MANAGER_FIELDS,
  model: Schema.optionalKey(
    describeWire(
      modelChoiceSchema.fields.model,
      `The model it runs on, by its catalog id, as ${MEMBER_MCP_TOOL.LIST_MODELS} lists it; ` +
        "left out with effort, the member's default model and effort.",
    ),
  ),
  sharedWith: Schema.optionalKey(
    describeWire(
      managerCreateRequestSchema.fields.privateTo.schema,
      "Limits its access: the account ids of the workspace members who can open it beside the " +
        `member, as ${MEMBER_MCP_TOOL.LIST_WORKSPACE_MEMBERS} answered them; empty for the member ` +
        "alone. Left out, everyone in the workspace can open it.",
    ),
  ),
});

export const MEMBER_CREATE_MANAGER_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.CREATE_MANAGER,
  description:
    "Make a new Manager in a workspace the member belongs to, as the member's own New Manager " +
    "would: owned by them, from a name or a starter template, with its face, standing " +
    "instructions (what it owns and how it works), and model where given, the member's " +
    `default model where not. It introduces itself to the member when ` +
    `made; to hand it work, message it with ${MEMBER_MCP_TOOL.MESSAGE_AGENT} after.`,
  input: CreateManagerInputSchema,
  annotations: ADDITIVE,
  run: ({ workspace, ...asked }) =>
    listWriteAsMember(workspace, (call) => runCreateManager(call, asked)),
});

const MANAGER_ID_INPUT = describeWire(
  wireUuidSchema,
  `The Manager's id, as ${MEMBER_MCP_TOOL.LIST_AGENTS} answered it.`,
);

export const ManagerInputSchema = Schema.Struct({ agentId: MANAGER_ID_INPUT });

export const LIST_MANAGER_MEMBERS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS,
  description:
    "List a Manager's owner and the people added to it by name, as its Settings show them: each " +
    "by account id, and whether they own it. It runs on the owner's subscriptions and API keys. " +
    "They alone can open a Manager with limited access; everyone in the workspace can open any " +
    "other. " +
    `${MEMBER_MCP_TOOL.LIST_WORKSPACE_MEMBERS} gives their names.`,
  input: ManagerInputSchema,
  annotations: READ_ONLY,
  run: ({ agentId }) => listManagerMembersAsMember(agentId),
});

const AddManagerMemberInputSchema = Schema.Struct({
  agentId: MANAGER_ID_INPUT,
  userId: describeWire(
    managerMemberAddRequestSchema.fields.userId,
    "The account id of the workspace member to add, as " +
      `${MEMBER_MCP_TOOL.LIST_WORKSPACE_MEMBERS} answered it.`,
  ),
});

export const ADD_MANAGER_MEMBER_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.ADD_MANAGER_MEMBER,
  description:
    "Add someone in the workspace to a Manager the member can open. They can then open the " +
    "whole chat of one with limited access, its tasks, and their agents, what was said before " +
    "they joined included, and keep access to one everyone can open if its access is limited " +
    "later. Anyone who can open it may add another. Add someone only when the member asks for " +
    "it.",
  input: AddManagerMemberInputSchema,
  annotations: { ...ADDITIVE, idempotentHint: true },
  run: ({ agentId, userId }) => addManagerMemberAsMember(agentId, userId),
});

const RemoveManagerMemberInputSchema = Schema.Struct({
  agentId: MANAGER_ID_INPUT,
  userId: describeWire(
    managerMemberAddRequestSchema.fields.userId,
    `The account id to remove, as ${MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS} answered it; the ` +
      "member's own to leave.",
  ),
});

export const REMOVE_MANAGER_MEMBER_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.REMOVE_MANAGER_MEMBER,
  description:
    "Remove someone added to a Manager the member can open, or leave it by naming the " +
    "member's own account id. On one everyone can open, they no longer keep access if its " +
    "access is limited later. On one with limited access, the turns of the agents they " +
    "started under it stop, and they can open neither it nor its tasks. Nobody removes the " +
    "owner, the owner included: they hand it over in its Sharing settings, then leave. Remove " +
    "someone only when the member asks for it.",
  input: RemoveManagerMemberInputSchema,
  annotations: DESTRUCTIVE,
  run: ({ agentId, userId }) => removeManagerMemberAsMember(agentId, userId),
});

const LimitManagerAccessInputSchema = Schema.Struct({
  agentId: describeWire(
    wireUuidSchema,
    `The Manager's id, as ${MEMBER_MCP_TOOL.LIST_AGENTS} answered it.`,
  ),
});

export const LIMIT_MANAGER_ACCESS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIMIT_MANAGER_ACCESS,
  description:
    "Limit who can open a Manager that everyone in the workspace can open. Then only its " +
    `owner, the people added to it by name, whom ${MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS} answers, and the member ` +
    "can open it and its tasks. One whose owner left the workspace is refused. Its Settings " +
    "in the app open it to everyone again. Do it only when the member asks for it.",
  input: LimitManagerAccessInputSchema,
  annotations: DESTRUCTIVE,
  run: ({ agentId }) => managerMadePrivateAsMember(agentId),
});

export const LIST_MANAGER_SERVERS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_MANAGER_SERVERS,
  description:
    "List which of its owner's connections a Manager the member can open may use, by connection " +
    "name, as allowedServers. It and its agents are handed no other of them. A Manager may use " +
    "every one, those connected later included, until its owner chooses.",
  input: ManagerInputSchema,
  annotations: READ_ONLY,
  run: ({ agentId }) => listManagerServersAsMember(agentId),
});

const SetManagerServersInputSchema = Schema.Struct({
  agentId: MANAGER_ID_INPUT,
  allowedServers: describeWire(
    managerServersSchema.fields.allowedServers,
    `The connections it may use, by the connection name ${MEMBER_MCP_TOOL.LIST_INTEGRATIONS} ` +
      "answered or a custom MCP server's name, the whole list, which replaces the one standing; " +
      "empty allows none.",
  ),
});

export const SET_MANAGER_SERVERS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.SET_MANAGER_SERVERS,
  description:
    "Choose which of the member's own connections a Manager they own may use. Only its " +
    "owner may. Everyone who can open the Manager can then have it act through them, so allow one only " +
    `when the member asks for it. Read what stands first with ${MEMBER_MCP_TOOL.LIST_MANAGER_SERVERS}, ` +
    "since the list replaces it.",
  input: SetManagerServersInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ agentId, allowedServers }) => setManagerServersAsMember(agentId, allowedServers),
});

export const AgentIdInputSchema = Schema.Struct({ agentId: ReadAgentInputSchema.fields.agentId });

const MessageAgentInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(AGENT_BOUNDS.MAX_MESSAGE_CHARS)),
    "What to tell the agent, as the member's own words: it reads them as a message the member " +
      "typed in its composer.",
  ),
  queue: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "false or left out to steer it into the turn under way, as the composer's ↩ would, or " +
        "start a turn on an idle agent; true to queue it behind the agent's turn, as the " +
        "composer's ⌘↩ would: it waits unsent, and goes as the member's next message once the " +
        "turn and every message queued before it are over, at once where the agent stands " +
        "idle. Any member who may message the agent queues to it. A Manager takes no queue.",
    ),
  ),
  threadRoot: Schema.optionalKey(
    describeWire(
      managerChatReadingIdSchema,
      `For a Manager, a message's id as ${MEMBER_MCP_TOOL.READ_MANAGER_CHAT} answered it, to ` +
        "reply in the thread it stands in, as the member's reply in that thread would; leave it " +
        "out to write in the chat itself.",
    ),
  ),
});

type MessageAgentInput = typeof MessageAgentInputSchema.Type;

export const THREAD_REPLY_REFUSAL = {
  NOT_MANAGER:
    "Not sent: threadRoot names a thread of a Manager's chat, and that agent is a coding agent; " +
    "leave threadRoot out to message it.",
  NO_THREAD:
    "Not sent: that Manager's chat holds no message of that threadRoot id; " +
    `${MEMBER_MCP_TOOL.READ_MANAGER_CHAT} names its messages.`,
} as const;

function threadReplyRefusalWords(refusal: HostedRefusal): string {
  return refusal.error === HOSTED_API_ERROR.INVALID_REQUEST
    ? THREAD_REPLY_REFUSAL.NO_THREAD
    : messageRefusalWords(refusal);
}

const threadReplyChat = (userId: string, agent: Agent, threadRoot: string | undefined) =>
  threadRoot === undefined
    ? Effect.succeed(Result.succeed(undefined))
    : Effect.result(
        chatOfLine(userId, agent, { sender: { kind: MESSAGE_SENDER.MEMBER, userId } }, threadRoot),
      );

const MANAGER_QUEUE_NOTE = {
  SENT: "Not queued: a Manager takes no queue, so this went to its chat now, as queue false sends it.",
  HELD: "Not queued: a Manager takes no queue, so this goes to its chat as queue false sends it, held only until the Manager starts.",
} as const;

const QUEUE_MESSAGE_REFUSAL = {
  FULL: `Not queued: that agent's queue already holds ${AGENT_QUEUE_BOUNDS.MAX_MESSAGES} messages.`,
  UNAVAILABLE: "Not queued: the service could not take the message just now.",
} as const;

function queueRefusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return QUEUE_MESSAGE_REFUSAL.FULL;
    case HOSTED_API_ERROR.NOT_FOUND:
      return MESSAGE_AGENT_REFUSAL.NO_AGENT;
    default:
      return QUEUE_MESSAGE_REFUSAL.UNAVAILABLE;
  }
}

const waitCursorAnswerBefore = (call: AgentCall, agentId: string) =>
  waitCursorBefore(call, agentId).pipe(
    Effect.tapError(logStoreFailureAmong),
    Effect.orElseSucceed(() => Option.none<string>()),
    Effect.map(
      Option.match({
        onNone: () => undefined,
        onSome: (waitCursor) => ({ waitCursor }),
      }),
    ),
  );

const memberQueue = (call: AgentCall, userId: string, agent: Agent, text: string) =>
  Effect.gen(function* () {
    const id = call.clientKey;
    const before = yield* waitCursorAnswerBefore(call, agent.id);

    const changed = yield* Effect.result(
      changedAgentQueue(userId, agent, { change: QUEUE_CHANGE.ADD, id, text }),
    );

    if (Result.isFailure(changed)) return agentToolRejected(queueRefusalWords(changed.failure));
    const { queue, handedOn } = changed.success;
    const place = queue.messages.findIndex((message) => message.id === id);

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      delivery: place === -1 ? QUEUE_DELIVERY.HANDED_ON : QUEUE_DELIVERY.QUEUED,
      ...(place === -1 ? undefined : { messageId: id, ahead: place }),
      ...(queue.paused === undefined ? undefined : { paused: queue.paused }),
      agent: { id: agent.id, title: agentName(agent), model: agent.model },
      ...(handedOn && place === -1 ? before : undefined),
    };
  });

const memberMessage = (
  call: AgentCall,
  { agentId, text, queue = false, threadRoot }: MessageAgentInput,
) =>
  orStoreRefusal(
    Effect.gen(function* () {
      const found = yield* workspaceAgentOf(call.caller, agentId);

      if (Option.isNone(found)) return agentToolRejected(MESSAGE_AGENT_REFUSAL.NO_AGENT);
      const { agent } = found.value;

      if (agent.archivedAt !== null) return agentToolRejected(MESSAGE_AGENT_REFUSAL.ARCHIVED);

      if (threadRoot !== undefined && agent.kind !== AGENT_KIND.MANAGER) {
        return agentToolRejected(THREAD_REPLY_REFUSAL.NOT_MANAGER);
      }

      const userId = callerUserId(call.caller);
      const settled = yield* settledTaskRefusal(userId, agent.taskId);

      if (Option.isSome(settled)) return agentToolRejected(settled.value);

      if (queue && agent.kind !== AGENT_KIND.MANAGER)
        return yield* memberQueue(call, userId, agent, text);
      const reply = yield* threadReplyChat(userId, agent, threadRoot);

      if (Result.isFailure(reply)) return agentToolRejected(threadReplyRefusalWords(reply.failure));
      const chat = reply.success;
      const root = chat?.threadRoot ?? undefined;

      const before = yield* waitCursorAnswerBefore(call, agentId);
      const line = { text, clientKey: call.clientKey };

      const sent = yield* Effect.result(
        chat === undefined
          ? Effect.map(steerMemberWords(call.writer, userId, agent, line), (written) => ({
              ...written,
              answer: undefined,
            }))
          : steerChatWords(call.writer, yield* memberDb(userId), agent, { ...line, chat }),
      );

      if (Result.isFailure(sent)) return agentToolRejected(messageRefusalWords(sent.failure));
      const { outcome, answer } = sent.success;

      if (chat !== undefined && root !== undefined && outcome === STEER_OUTCOME.SENT) {
        yield* afterResponse(
          "a chat reply's Slack post",
          postChatReplyToSlack(agent, root, text, { memberId: userId, messageId: chat.id, answer }),
        );
      }

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: outcome,
        agent: { id: agent.id, title: agentName(agent), model: agent.model },
        ...(root === undefined ? undefined : { threadRoot: root }),
        ...(outcome === STEER_OUTCOME.SENT ? before : undefined),
        ...(queue
          ? {
              note:
                outcome === STEER_OUTCOME.QUEUED
                  ? MANAGER_QUEUE_NOTE.HELD
                  : MANAGER_QUEUE_NOTE.SENT,
            }
          : undefined),
      };
    }),
  );

export const MEMBER_MESSAGE_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.MESSAGE_AGENT,
  description:
    "Send a coding agent or Manager the member can see a message, by its id, as the member's " +
    "own words, as their composer would: it lands in the agent's conversation under the " +
    "member's name, and in a Manager's chat as a new message of theirs, or, with threadRoot, " +
    "as their reply in one of its threads, and a teammate's " +
    "agent reads it under the member's label. A running agent reads it at " +
    "its next step, and an idle one starts a turn on it. " +
    "With queue true, a coding agent holds it behind its turn instead, and answers " +
    "`accepted` with `delivery` `queued`, the queued message's `messageId`, which " +
    `${MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE} takes, and how many messages stand \`ahead\` of it, or ` +
    `\`handed-on\` where the agent stood idle and it goes at once, unconfirmed, since a refusal puts it back and pauses the queue, with a \`waitCursor\` ${MEMBER_MCP_TOOL.WAIT_FOR_AGENT} takes to wait for the reply; and \`paused\` with why where ` +
    `the queue stands paused, which sends nothing until ${MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE} resumes it. ` +
    "A Manager takes no queue: queue true posts to its chat as false does, and its answer's " +
    "`note` says it was not queued.",
  input: MessageAgentInputSchema,
  annotations: ADDITIVE,
  run: (asked) =>
    writeAsMember(workspaceOfAgent(asked.agentId), MESSAGE_AGENT_REFUSAL.NO_AGENT, (call) =>
      memberMessage(call, asked),
    ),
});

const QUEUED_MESSAGE_ID_INPUT = describeWire(
  wireUuidSchema,
  `The queued message's id, as ${MEMBER_MCP_TOOL.MESSAGE_AGENT} answered it where it queued ` +
    `it, or as ${MEMBER_MCP_TOOL.READ_AGENT}'s queue lists it.`,
);

const QUEUED_WORDS_INPUT = describeWire(
  MessageAgentInputSchema.fields.text,
  "Its new words, as the member's own: they replace its words, and it goes without the files " +
    "it carried.",
);

const MemberQueueChangeSchema = Schema.Union([
  Schema.Struct({ change: Schema.Literal(QUEUE_CHANGE.RESUME) }),
  Schema.Struct({
    change: Schema.Literal(QUEUE_CHANGE.HOLD),
    messageId: QUEUED_MESSAGE_ID_INPUT,
    held: describeWire(
      Schema.Boolean,
      "true to hold it, as the member's Edit does, so the queue sends what stands ahead of it " +
        "and nothing from it on; false to let it go again.",
    ),
  }),
  Schema.Struct({
    change: Schema.Literal(QUEUE_CHANGE.EDIT),
    messageId: QUEUED_MESSAGE_ID_INPUT,
    text: QUEUED_WORDS_INPUT,
  }),
  Schema.Struct({
    change: Schema.Literal(QUEUE_CHANGE.DELETE),
    messageId: QUEUED_MESSAGE_ID_INPUT,
  }),
  Schema.Struct({
    change: Schema.Literal(QUEUE_CHANGE.REORDER),
    order: describeWire(
      Schema.Array(wireUuidSchema).check(Schema.isMaxLength(AGENT_QUEUE_BOUNDS.MAX_MESSAGES)),
      "Every message the queue holds, by its id, each once, in the order they are to go.",
    ),
  }),
  Schema.Struct({
    change: Schema.Literal(QUEUE_CHANGE.STEER),
    messageId: QUEUED_MESSAGE_ID_INPUT,
    text: Schema.optionalKey(QUEUED_WORDS_INPUT),
  }),
]);

const ChangeAgentQueueInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  change: describeWire(
    MemberQueueChangeSchema,
    "The change: resume the paused queue; hold a message or let it go; edit its words; " +
      "delete it; reorder the queue; or steer a message into the turn under way now, with new " +
      "words or as it stands.",
  ),
});

type ChangeAgentQueueInput = typeof ChangeAgentQueueInputSchema.Type;

export const CHANGE_QUEUE_REFUSAL = {
  MANAGER: `Not changed: a Manager takes no queue; ${MEMBER_MCP_TOOL.MESSAGE_AGENT} posts to its chat.`,
  NO_MESSAGE:
    "Not changed: that agent's queue holds no message of that id; it may have gone already. " +
    `${MEMBER_MCP_TOOL.READ_AGENT} lists the queue.`,
  BAD_ORDER:
    "Not changed: name every message the queue holds, each once, in the order they are to go; " +
    `${MEMBER_MCP_TOOL.READ_AGENT} lists them.`,
  UNAVAILABLE: "Not changed: the service could not change the queue just now; try again.",
} as const;

function changeQueueRefusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return CHANGE_QUEUE_REFUSAL.NO_MESSAGE;
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return CHANGE_QUEUE_REFUSAL.BAD_ORDER;
    default:
      return CHANGE_QUEUE_REFUSAL.UNAVAILABLE;
  }
}

const memberQueueChange = (call: AgentCall, { agentId, change }: ChangeAgentQueueInput) =>
  orStoreRefusal(
    Effect.gen(function* () {
      const found = yield* workspaceAgentOf(call.caller, agentId);

      if (Option.isNone(found)) return agentToolRejected(MESSAGE_AGENT_REFUSAL.NO_AGENT);
      const { agent } = found.value;

      if (agent.kind === AGENT_KIND.MANAGER) return agentToolRejected(CHANGE_QUEUE_REFUSAL.MANAGER);

      if (agent.archivedAt !== null) return agentToolRejected(MESSAGE_AGENT_REFUSAL.ARCHIVED);
      const userId = callerUserId(call.caller);
      const settled = yield* settledTaskRefusal(userId, agent.taskId);

      if (Option.isSome(settled)) return agentToolRejected(settled.value);

      const before = yield* waitCursorAnswerBefore(call, agentId);
      const changed = yield* Effect.result(changedAgentQueue(userId, agent, change));

      if (Result.isFailure(changed)) {
        return agentToolRejected(changeQueueRefusalWords(changed.failure));
      }

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        queue: queueRecord(changed.success.queue),
        agent: { id: agent.id, title: agentName(agent), model: agent.model },
        ...(changed.success.handedOn ? before : undefined),
      };
    }),
  );

export const CHANGE_AGENT_QUEUE_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE,
  description:
    "Change the queue of a coding agent the member may message, by its id, as their queue " +
    `controls would: the messages ${MEMBER_MCP_TOOL.MESSAGE_AGENT}'s queue left waiting behind ` +
    `its turn, each by the id ${MEMBER_MCP_TOOL.MESSAGE_AGENT} answered as it queued it and ` +
    `${MEMBER_MCP_TOOL.READ_AGENT} lists. Resume a queue a Stop, a ` +
    "failed turn, or a refused hand-off paused; hold a message, so the queue stops at it, or " +
    "let it go; edit its words; delete it; reorder the queue; or steer a message into the turn " +
    "under way now, which takes it out of the queue. Any member who may message the agent " +
    "changes any message in its queue, whoever queued it. Where the agent stands idle, every change " +
    "but a delete hands the next message on at once, as a turn's end would, a steer starting a " +
    "turn with its message. A change that hands a message on, a steer included, answers a " +
    `waitCursor, which ${MEMBER_MCP_TOOL.WAIT_FOR_AGENT} takes to wait for the agent's reply to it.`,
  input: ChangeAgentQueueInputSchema,
  annotations: DESTRUCTIVE,
  run: (asked) =>
    writeAsMember(workspaceOfAgent(asked.agentId), MESSAGE_AGENT_REFUSAL.NO_AGENT, (call) =>
      memberQueueChange(call, asked),
    ),
});

export const MEMBER_STOP_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.STOP_AGENT,
  description:
    "Stop a coding agent or Manager the member can see, by its id, as their Stop button would: its turn " +
    "under way is canceled and its status reads canceled, while the agent stays available, its " +
    "transcript and branch kept, and a later message starts a new turn. " +
    "Every stop also cancels " +
    "the agent's booked wakeup and pauses a coding agent's queue until " +
    `${MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE} resumes it, an idle agent's included. ` +
    `${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} reads where it stopped.`,
  input: AgentIdInputSchema,
  annotations: DESTRUCTIVE,
  run: (asked) =>
    writeAsMember(workspaceOfAgent(asked.agentId), AGENT_TOOL_REFUSAL.NO_AGENT, (call) =>
      runStopAgent(call, asked),
    ),
});

const UpdateAgentInputSchema = Schema.Struct({
  ...UPDATE_AGENT_TOOL.inputSchema.fields,
  agentId: AgentIdInputSchema.fields.agentId,
  pinned: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "Whether the member keeps it pinned in their sidebar, the pin theirs alone.",
    ),
  ),
  archived: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "true to archive it, with reason; false to bring it back; named with no other change.",
    ),
  ),
  reason: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(
        Schema.isNonEmpty(),
        Schema.isMaxLength(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS),
      ),
      "Why it is archived, in a short sentence its archived banner shows beside the member's " +
        "name, such as its pull request having merged; required with archived: true, and " +
        "refused otherwise.",
    ),
  ),
});

const UPDATE_AGENT_ARCHIVE_REFUSAL = {
  NOT_ALONE:
    "Not changed: archived is a change of its own, so name it with agentId alone, and reason " +
    "where it is true; make the other changes in another call.",
  REASON_ALONE: "Not changed: reason goes with archived: true alone.",
} as const;

export const MEMBER_UPDATE_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.UPDATE_AGENT,
  description:
    "Change a coding agent or Manager the member can see, by its id, as the member's own menu, model " +
    "chip, and composer would: rename it (empty clears the title), " +
    "move it to another model " +
    `and effort, and context window, from its next step, as ${MEMBER_MCP_TOOL.LIST_MODELS} ` +
    "lists them, pin or unpin it in the member's sidebar, or replace the list of MCP servers " +
    "switched off for it, or change a Manager's personal name, face, or instructions (read its standing " +
    `instructions first with ${MEMBER_MCP_TOOL.READ_AGENT} and includeInstructions: true). ` +
    "Name at least one change, a model only with its effort and a " +
    "contextWindow only with them, required where the model's " +
    `${MEMBER_MCP_TOOL.LIST_MODELS} contextWindows are not empty; the changes land together ` +
    "or not at all. archived: true, with a reason and no other change, archives it as the " +
    `member's Archive agent would: it is stopped first, as ${MEMBER_MCP_TOOL.STOP_AGENT} would, ` +
    "its open asks are withdrawn, and it leaves every list but the archived ones and takes no " +
    "message, its transcript, branch, and pull request kept; one on a member's device has its " +
    "folder removed there, so what it never pushed is lost. One still starting is refused, and " +
    "a Chief of Staff is never archived. archived: false, alone, brings it back: it starts no " +
    "turn, its withdrawn asks stay withdrawn, and its paused queue stays paused until " +
    `${MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE} resumes it.`,
  input: UpdateAgentInputSchema,
  annotations: DESTRUCTIVE,
  run: ({ archived, reason, ...asked }) => {
    const { agentId, ...changes } = asked;

    if (archived !== undefined && Object.keys(changes).length > 0) {
      return Effect.succeed(agentToolRejected(UPDATE_AGENT_ARCHIVE_REFUSAL.NOT_ALONE));
    }

    if (reason !== undefined && archived !== true) {
      return Effect.succeed(agentToolRejected(UPDATE_AGENT_ARCHIVE_REFUSAL.REASON_ALONE));
    }

    return writeAsMember(workspaceOfAgent(agentId), AGENT_TOOL_REFUSAL.NO_AGENT, (call) => {
      if (archived === undefined) return runUpdateAgent(call, asked);

      return archived
        ? runArchiveAgent(call, reason === undefined ? { agentId } : { agentId, reason })
        : runUnarchiveAgent(call, { agentId });
    });
  },
});

const LIFECYCLE_VERB = { REWOUND: "rewound", DELETED: "deleted", WOKEN: "woken" } as const;

type LifecycleVerb = (typeof LIFECYCLE_VERB)[keyof typeof LIFECYCLE_VERB];

const AGENT_LIFECYCLE_REFUSAL = {
  NO_AGENT: AGENT_TOOL_REFUSAL.NO_AGENT,
  NO_LINE:
    "Not rewound: that agent is none the member can see, is archived, or holds no line of " +
    `that lineId; ${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} names each line's lineId.`,
  INSIDE_TURN:
    "Not rewound: that line was sent while a turn was working, so the agent cannot be taken " +
    "back to just before it; name a line that opened a turn.",
  AT_WORK: (verb: string) =>
    `Not ${verb}: the agent is starting or running, and this stops nothing. Stop it with ` +
    `${MEMBER_MCP_TOOL.STOP_AGENT}, then call this again.`,
  CHIEF_OF_STAFF: "Not deleted: a member's Chief of Staff is never deleted.",
  RETIRED: "Not woken: that agent is archived, and an archived agent's sandbox is not woken.",
  SNAPSHOT_GONE: "Not woken: the sandbox's snapshot is gone, so nothing can resume it.",
  UNAVAILABLE: (verb: string) =>
    `Not ${verb}: the service could not do it just now. The call may be made again.`,
} as const;

function lifecycleRefusalWords(refusal: HostedRefusal, verb: LifecycleVerb) {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return verb === LIFECYCLE_VERB.REWOUND
        ? AGENT_LIFECYCLE_REFUSAL.NO_LINE
        : AGENT_LIFECYCLE_REFUSAL.NO_AGENT;
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return verb === LIFECYCLE_VERB.DELETED
        ? AGENT_LIFECYCLE_REFUSAL.CHIEF_OF_STAFF
        : AGENT_LIFECYCLE_REFUSAL.INSIDE_TURN;
    case HOSTED_API_ERROR.AGENT_NOT_READY:
      return AGENT_LIFECYCLE_REFUSAL.AT_WORK(verb);
    case HOSTED_API_ERROR.AGENT_RETIRED:
      return AGENT_LIFECYCLE_REFUSAL.RETIRED;
    case HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE:
      return AGENT_LIFECYCLE_REFUSAL.SNAPSHOT_GONE;
    default:
      return AGENT_LIFECYCLE_REFUSAL.UNAVAILABLE(verb);
  }
}

const lifecycleAsMember = <R>(
  verb: LifecycleVerb,
  run: (db: MemberDatabase) => Effect.Effect<WireRecord, HostedRefusal, R>,
) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;

    return yield* run(yield* memberDb(member.userId)).pipe(
      Effect.catch((refusal) =>
        Effect.succeed(agentToolRejected(lifecycleRefusalWords(refusal, verb))),
      ),
    );
  });

const RewindAgentInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  lineId: describeWire(
    agentRewindRequestSchema.fields.messageId,
    `The line to take the agent back to the moment before, by the lineId ` +
      `${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} names on a line sent to the agent.`,
  ),
});

export const REWIND_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.REWIND_AGENT,
  description:
    "Rewind a coding agent the member can see, by its id, as the member's own Rewind would: " +
    "it is taken back to just before one of the lines sent to it, as though that line and " +
    "everything after it were never said, the workers it started since deleted. It stops no " +
    `turn: an agent starting or running is refused, and ${MEMBER_MCP_TOOL.STOP_AGENT} stops it ` +
    "first; it cancels a wakeup the agent booked and ends its idle runner. Its checkout " +
    "and branch are left as they stand: only the conversation goes back. Name the line by the " +
    `lineId ${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} names on it; a line sent while a turn was working is ` +
    "refused. Only the member who started an agent rewinds one on their own GitHub token, " +
    "subscription, or Mac. " +
    `${MEMBER_MCP_TOOL.MESSAGE_AGENT} then starts it again from there.`,
  input: RewindAgentInputSchema,
  annotations: { readOnlyHint: false, destructiveHint: true },
  run: ({ agentId, lineId }) =>
    lifecycleAsMember(LIFECYCLE_VERB.REWOUND, (db) =>
      Effect.map(rewoundStoppedAgentById(db, agentId, lineId), (agent) => ({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: { id: agent.id, title: agent.title ?? agent.model, status: agent.status },
      })),
    ),
});

export const DELETE_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.DELETE_AGENT,
  description:
    "Delete a coding agent or Manager the member can see, by its id, for good, as the member's own " +
    "Delete agent would: its transcript is deleted and its session ended, and nothing brings " +
    "it back. It stops nothing: an agent starting or running is refused, and " +
    `${MEMBER_MCP_TOOL.STOP_AGENT} stops it first. Its branch and pull request on ` +
    "GitHub stay, and so do a Manager's tasks, which everyone in the workspace can then open, " +
    "even those of one with limited access. A member's Chief of Staff is never deleted. Any member who can see an agent " +
    "may delete it, as in the app. Delete only an " +
    "agent the member asked you to; to put one away and keep it, archive it with " +
    `${MEMBER_MCP_TOOL.UPDATE_AGENT}'s archived instead.`,
  input: AgentIdInputSchema,
  annotations: DESTRUCTIVE,
  run: ({ agentId }) =>
    lifecycleAsMember(LIFECYCLE_VERB.DELETED, (db) =>
      Effect.as(deletedStoppedAgent(db, agentId), {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        deleted: true,
      }),
    ),
});

export const WAKE_AGENT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.WAKE_AGENT,
  description:
    "Wake the cloud sandbox of a coding agent the member can see, by its id, as the member's " +
    "own Resume would: a stopped sandbox is resumed from its snapshot with its files, and the " +
    "agent's runner is started where none runs, so its next message, shell, or shared port " +
    "answers at once. A sandbox already running is left as it is, and one never opened stays " +
    "starting until the agent's first command. An archived agent is not woken.",
  input: AgentIdInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ agentId }) =>
    lifecycleAsMember(LIFECYCLE_VERB.WOKEN, (db) =>
      Effect.gen(function* () {
        const sandbox = yield* resumedAgentSandbox(db, agentId);
        yield* warmedAgent(db, agentId);

        return { status: ACTION_RESULT_STATUS.ACCEPTED, sandbox };
      }),
    ),
});

const memberPortsReach = (agentId: string) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;

    return { db: yield* memberDb(member.userId), agentId };
  });

const ShareAgentPortInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  port: describeWire(
    SHARE_PORT_TOOL.inputSchema.fields.port,
    `The port to share, one a server listens on as ${MEMBER_MCP_TOOL.LIST_AGENT_PORTS} lists ` +
      "them; null to stop sharing.",
  ),
});

export const LIST_AGENT_PORTS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_AGENT_PORTS,
  description:
    "List the TCP ports a server listens on in the cloud sandbox of a coding agent the member " +
    "can see, by its id, such as a dev server it started, the lowest first, and the port it " +
    `shares by link now, if any, with that link, to choose one to share with ` +
    `${MEMBER_MCP_TOOL.SHARE_AGENT_PORT}. A sandbox that is not running is never woken: it ` +
    "answers running false with no ports, as does an agent on a Mac outside a VM, while an " +
    "agent in a VM on a Mac is refused, since its ports can't be reached yet.",
  input: AgentIdInputSchema,
  annotations: READ_ONLY,
  run: (asked) => Effect.flatMap(memberPortsReach(asked.agentId), runListPortsShared),
});

export const SHARE_AGENT_PORT_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.SHARE_AGENT_PORT,
  description:
    "Share a port of the cloud sandbox of a coding agent the member can see, by its id, by a " +
    "link, so a running app, such as a dev server it started, opens from a browser, as the " +
    "member's Share would: a member of the agent's workspace who can reach it opens it signed " +
    "in. One port is " +
    "shared at a time: sharing another replaces the first, and the link lives only while the " +
    "sandbox runs; a sandbox that is not running is refused, never woken. Pass null to stop " +
    "sharing. " +
    `${MEMBER_MCP_TOOL.LIST_AGENT_PORTS} reads the link back.`,
  input: ShareAgentPortInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  needsPreviewLinks: true,
  run: ({ agentId, port }) =>
    Effect.flatMap(memberPortsReach(agentId), (reach) => runMemberSharePort(reach, { port })),
});

const BROWSER_TAB_REFUSAL = {
  NOT_FOUND:
    "Not run: the member sees no such agent, or no such tab in its browser; " +
    `${MEMBER_MCP_TOOL.LIST_AGENT_BROWSER_TABS} lists its tabs.`,
  NOT_PERMITTED:
    "Not run: only the agent's starter may drive its browser, since the agent works on their " +
    "own GitHub token.",
  RETIRED: "Not opened: the agent is archived.",
  NOT_READY:
    "Not opened: the agent has opened no sandbox yet, or its sandbox is starting. The call " +
    "may be made again in a moment.",
  NOT_AN_ADDRESS: "Not opened: give an http or https address.",
  UNAVAILABLE:
    "Not run: the agent's browser could not be reached just now. The call may be made again.",
  UNSUPPORTED: "Not opened: the browser isn't available yet on that agent's machine.",
} as const;

const BROWSER_TAB_REFUSAL_WORDS = new Map<HostedRefusal["error"], string>([
  [HOSTED_API_ERROR.NOT_FOUND, BROWSER_TAB_REFUSAL.NOT_FOUND],
  [HOSTED_API_ERROR.NOT_PERMITTED, BROWSER_TAB_REFUSAL.NOT_PERMITTED],
  [HOSTED_API_ERROR.AGENT_RETIRED, BROWSER_TAB_REFUSAL.RETIRED],
  [HOSTED_API_ERROR.AGENT_NOT_READY, BROWSER_TAB_REFUSAL.NOT_READY],
  [HOSTED_API_ERROR.INVALID_REQUEST, BROWSER_TAB_REFUSAL.NOT_AN_ADDRESS],
]);

const BROWSER_TAB_DRIVER = {
  AGENT: "agent",
  YOU: "you",
  ANOTHER_MEMBER: "another member",
} as const;

function memberBrowserTab(tab: AgentBrowserTab, userId: string) {
  const driver =
    tab.driver === null
      ? BROWSER_TAB_DRIVER.AGENT
      : tab.driver.userId === userId
        ? BROWSER_TAB_DRIVER.YOU
        : BROWSER_TAB_DRIVER.ANOTHER_MEMBER;

  return {
    id: tab.id,
    address: tab.address,
    title: tab.title,
    openedBy: tab.openedBy.kind,
    driver,
    ...(tab.driver !== null && { heldUntil: new Date(tab.driver.heldUntil).toISOString() }),
  };
}

function browserTabRefusalWords(refusal: HostedRefusal | BrowserUnsupported): string {
  if ("_tag" in refusal) return BROWSER_TAB_REFUSAL.UNSUPPORTED;

  return BROWSER_TAB_REFUSAL_WORDS.get(refusal.error) ?? BROWSER_TAB_REFUSAL.UNAVAILABLE;
}

const browserTabAnswer = <A, R>(
  operation: (db: MemberDatabase) => Effect.Effect<A, HostedRefusal | BrowserUnsupported, R>,
  answered: (answer: A, userId: string) => WireRecord,
) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;

    return yield* operation(yield* memberDb(member.userId)).pipe(
      Effect.map((answer) => answered(answer, member.userId)),
      Effect.catch((refusal) => Effect.succeed(agentToolRejected(browserTabRefusalWords(refusal)))),
    );
  });

const oneTab = ({ tab }: { readonly tab: AgentBrowserTab }, userId: string): WireRecord => ({
  status: ACTION_RESULT_STATUS.ACCEPTED,
  tab: memberBrowserTab(tab, userId),
});

const AgentBrowserTabInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  tabId: describeWire(
    wireUuidSchema,
    `The tab's id, as ${MEMBER_MCP_TOOL.LIST_AGENT_BROWSER_TABS} answered it.`,
  ),
});

const OpenAgentBrowserTabInputSchema = Schema.Struct({
  agentId: AgentIdInputSchema.fields.agentId,
  address: describeWire(Schema.String, "The http or https address to open the tab at."),
});

const TAKEOVER_WORDS =
  `A takeover stands for ${BROWSER_TAKEOVER_HOLD_MS / 1_000} seconds past the member's last ` +
  `take, which ${MEMBER_MCP_TOOL.TAKE_OVER_AGENT_BROWSER_TAB} moves on when called again, and ` +
  "the tab goes back to the agent once it lapses.";

export const LIST_AGENT_BROWSER_TABS_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.LIST_AGENT_BROWSER_TABS,
  description:
    "List the tabs open in the cloud browser of a coding agent the member can see, by its id, " +
    "the oldest first, as the agent's Browser tab lists them: each by its id, address, and " +
    "title, who opened it, the agent or a member, and who drives it, the agent, you (the " +
    "member), or another member, with when that member's takeover lapses.",
  input: AgentIdInputSchema,
  annotations: READ_ONLY,
  run: ({ agentId }) =>
    browserTabAnswer(
      (db) => listAgentBrowserTabs(db, { agentId }),
      ({ tabs }, userId) => ({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        tabs: tabs.map((tab) => memberBrowserTab(tab, userId)),
      }),
    ),
});

export const OPEN_AGENT_BROWSER_TAB_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.OPEN_AGENT_BROWSER_TAB,
  description:
    "Open a tab at an http or https address in the cloud browser of a coding agent the member " +
    "can see and controls, by its id, as the member's Browser tab opens one, such as a sign-in " +
    "page the member should finish for the agent; a stopped sandbox is resumed for it. The " +
    "tab is taken over for the member at once, so the agent does not act on it until it is " +
    `handed back with ${MEMBER_MCP_TOOL.HAND_BACK_AGENT_BROWSER_TAB}. ${TAKEOVER_WORDS}`,
  input: OpenAgentBrowserTabInputSchema,
  annotations: ADDITIVE,
  run: ({ agentId, address }) =>
    browserTabAnswer((db) => openAgentBrowserTab(db, { agentId, address }), oneTab),
});

export const TAKE_OVER_AGENT_BROWSER_TAB_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.TAKE_OVER_AGENT_BROWSER_TAB,
  description:
    "Take over a tab in the cloud browser of a coding agent the member controls, by the " +
    "agent's id and the tab's, as the member's Browser tab's Take over does, so the agent does " +
    `not act on it, or move the member's own takeover on. ${TAKEOVER_WORDS} A tab another ` +
    "member drives is left to them and answered with them as its driver.",
  input: AgentBrowserTabInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ agentId, tabId }) =>
    browserTabAnswer((db) => takeOverAgentBrowserTab(db, { agentId }, tabId), oneTab),
});

export const HAND_BACK_AGENT_BROWSER_TAB_TOOL = memberMcpTool({
  name: MEMBER_MCP_TOOL.HAND_BACK_AGENT_BROWSER_TAB,
  description:
    "Hand a tab the member drives in a coding agent's cloud browser back to the agent, by the " +
    "agent's id and the tab's, as the member's Browser tab's Hand back does, so the agent may " +
    "act on it again. A tab the member does not drive is left as it stands.",
  input: AgentBrowserTabInputSchema,
  annotations: IDEMPOTENT_CHANGE,
  run: ({ agentId, tabId }) =>
    browserTabAnswer((db) => handBackAgentBrowserTab(db, { agentId }, tabId), oneTab),
});
