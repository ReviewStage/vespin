import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  reserveTurnDescriptionNotes,
  settleTurnDescriptionNotes,
} from "@repo/database/models/agent-store";
import { INBOX_TOOL } from "@repo/features/inbox-wire";
import { pictureTypeSchema } from "@repo/features/picture-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { ACTION_RESULT_STATUS, isRecord, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { Effect, Exit, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { DRAFT_MCP_SERVER_TOOL, runDraftMcpServer } from "../../custom-mcp/draft-tool.js";
import {
  LIST_DISCORD_CHANNELS_TOOL,
  READ_DISCORD_TOOL,
  runListDiscordChannels,
  runReadDiscord,
} from "../../discord/discord-agent-tools.js";
import type { DiscordServer } from "../../discord/discord-server.js";
import type { HostedEnvironment } from "../../environment.js";
import type { GitHubApp } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import type { IntegrationConnect } from "../../integrations/integration-connect.js";
import type { PageLinks } from "../../pages/page-links.js";
import type { ModelCatalog } from "../../providers/model-catalog.js";
import {
  LIST_SLACK_CHANNELS_TOOL,
  REACT_SLACK_TOOL,
  READ_SLACK_TOOL,
  runListSlackChannels,
  runReactSlack,
  runReadSlack,
} from "../../slack/slack-agent-tools.js";
import type { SlackApp } from "../../slack/slack-app.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import {
  runSendSlackMessage,
  SEND_SLACK_MESSAGE_TOOL,
  sendSlackMessageToolOf,
} from "../../slack/slack-message-tool.js";
import {
  type CommentToolName,
  READ_COMMENTS_TOOL,
  REPLY_TO_COMMENT_TOOL,
  UPDATE_COMMENT_TOOL,
} from "../../tasks/comment-tools.js";
import { CODER_SHOW_PAGE_TOOL, showPageToolOf } from "../../tasks/page-tool.js";
import {
  LOOK_AT_PICTURE_TOOL,
  PICTURE_LOOK_STATUS,
  pictureNotLooked,
} from "../../tasks/picture-look.js";
import type { LinearApp } from "../../triggers/linear/linear-app-config.js";
import type { SentryApp } from "../../triggers/sentry/sentry-app-config.js";
import { READ_AGENT_CHANGES_TOOL, runReadAgentChanges } from "../agent-changes-tool.js";
import { runSendFeedback, SEND_FEEDBACK_TOOL } from "../agent-feedback-tool.js";
import {
  AGENT_CALLER,
  type AgentCall,
  ARCHIVE_AGENT_TOOL,
  agentToolRejected,
  CODER_READ_AGENT_TOOL,
  LIST_AGENTS_TOOL,
  LIST_MODELS_TOOL,
  LIST_TASKS_TOOL,
  READ_PAGE_TOOL,
  RETIRED_START_KEYS,
  runArchiveAgent,
  runListAgents,
  runListModels,
  runListTasks,
  runReadAgent,
  runReadPage,
  runStartAgent,
  runStopAgent,
  runUnarchiveAgent,
  runUpdateAgent,
  runUpdateTask,
  START_AGENT_TOOL,
  STOP_AGENT_TOOL,
  UNARCHIVE_AGENT_TOOL,
  UPDATE_AGENT_TOOL,
  UPDATE_TASK_TOOL,
} from "../agent-tools.js";
import { type AgentViewer, agentViewer } from "../answer-reach.js";
import {
  DELETE_AUTOMATION_TOOL,
  LIST_AUTOMATIONS_TOOL,
  RUN_AUTOMATION_TOOL,
  runDeleteAutomation,
  runListAutomations,
  runRunAutomation,
  runSaveOrProposeAutomation,
  SAVE_AUTOMATION_TOOL,
} from "../automation-tools.js";
import { type AgentBrowser, hostsNoBrowser } from "../browser/agent-browser.js";
import {
  BROWSER_TOOL,
  BROWSER_TOOL_REFUSAL,
  browserModelOutput,
  browserNotRun,
  runBrowserTool,
  storedBrowserOutput,
} from "../browser/browser-tool.js";
import {
  type AgentDoorSeams,
  runAgentComment,
  runAgentEditDescription,
  runAgentLookAtPicture,
  runAgentOpenPullRequest,
  runAgentPostPullRequestEvidence,
  runAgentShowMedia,
  runAgentShowPage,
} from "../coder-host/agent-doors.js";
import { MESSAGE_AGENT_TOOL, runMessageAgent } from "../coder-host/agent-message.js";
import { REACT_TO_AGENT_TOOL, runReactToAgent } from "../coder-host/agent-react.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import {
  DESCRIPTION_EDIT_REFUSAL,
  descriptionEditRejected,
  EDIT_DESCRIPTION_TOOL,
  requestedNotes,
} from "../coder-host/description-edit.js";
import { INBOX_TOOLS, postThreadToolOf, withdrawToolOf } from "../coder-host/inbox.js";
import { runAgentInbox } from "../coder-host/inbox-door.js";
import type { InboxSandboxDoor } from "../coder-host/inbox-image.js";
import {
  EDIT_CHAT_TOOL,
  REACT_CHAT_TOOL,
  READ_CHAT_MESSAGES_TOOL,
  READ_CHAT_THREAD_TOOL,
  runEditChat,
  runReactChat,
  runReadChatMessages,
  runReadChatThread,
  runSearchChat,
  SEARCH_CHAT_TOOL,
} from "../coder-host/manager-chat-tools.js";
import {
  CREATE_MANAGER_TOOL,
  runCreateOrProposeManager,
  withSharedWithNamed,
} from "../coder-host/manager-create.js";
import { LIST_OPEN_ASKS_TOOL, runListOpenAsks } from "../coder-host/open-asks-tool.js";
import { OPEN_PULL_REQUEST_TOOL, openPullRequestToolOf } from "../coder-host/pull-request.js";
import { PULL_REQUEST_EVIDENCE_TOOL } from "../coder-host/pull-request-evidence.js";
import { sessionsRouter } from "../coder-host/runtime-sessions.js";
import {
  RETIRED_SEND_KEYS,
  runSendToUser,
  SEND_TO_USER_TOOL,
  withOldKeysRead,
} from "../coder-host/send-to-user-tool.js";
import { SHOW_MEDIA_TOOL, showMediaToolOf } from "../coder-host/show-media.js";
import {
  CLAUDE_CODE_KEYS,
  runScheduleWakeup,
  SCHEDULE_WAKEUP_TOOL,
} from "../coder-host/wakeup-tool.js";
import {
  COMPUTER_TOOL,
  computerScreenshot,
  computerToolOf,
  computerWatched,
  runComputerTool,
  storedComputerOutput,
} from "../computer-tool.js";
import type { SandboxDesktop } from "../desktop/sandbox-desktop.js";
import { linkCheckedInput } from "../link-check.js";
import { machineCommandNotRun, RUN_ON_MAC_TOOL, runOnMacTool } from "../machine-command.js";
import { LIST_MACHINES_TOOL, runAgentListMachines } from "../machines-tool.js";
import {
  FORGET_MEMORY_TOOL,
  LIST_MEMORIES_TOOL,
  runAgentForget,
  runAgentListMemories,
  runAgentRecall,
  runAgentRemember,
  SAVE_MEMORY_TOOL,
  SEARCH_MEMORY_TOOL,
  saveMemoryToolOf,
} from "../memory-tools.js";
import {
  LIST_PORTS_TOOL,
  listPortsToolOf,
  type PortsReach,
  runListPorts,
  runSharePort,
  SHARE_PORT_TOOL,
} from "../port-tools.js";
import {
  EDIT_RUN_ACTION_TOOL,
  EDIT_SANDBOX_SETUP_TOOL,
  READ_SANDBOX_SETUP_TOOL,
  runEditRunAction,
  runEditSandboxSetup,
  runReadSandboxSetup,
  type SetupReach,
} from "../sandbox-setup-tools.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { runSettings, SETTINGS_TOOL, settingsToolOf } from "../settings-tool.js";
import { runSkills, SKILLS_TOOL } from "../skills-tool.js";
import {
  CREATE_SECTION_TOOL,
  DELETE_SECTION_TOOL,
  runCreateSection,
  runDeleteSection,
} from "../task-section-tools.js";
import { CREATE_TASK_TOOL, READ_TASK_TOOL, runCreateTask, runReadTask } from "../task-tools.js";
import type { AgentSandbox } from "../terminal/agent-sandbox.js";
import {
  READ_WORKING_BOARD_TOOL,
  runReadWorkingBoard,
  runUpdateWorkingBoard,
  UPDATE_WORKING_BOARD_TOOL,
} from "../working-board-tools.js";
import { RETIRED_LIST_KEYS } from "../workspace-agents.js";
import { LIST_WORKSPACE_MEMBERS_TOOL, runListWorkspaceMembers } from "../workspace-member-tool.js";
import { runWorkspaceSetup, WORKSPACE_SETUP_TOOL } from "../workspace-setup-tool.js";
import {
  type AgentStanding,
  GATES,
  OWN_THREAD_GATES,
  standingOf,
  TOOL_GATE,
  type ToolGate,
} from "./gates.js";
import { modelInputSchema } from "./model-input-schema.js";
import { unknownKeysRefusal } from "./unknown-keys.js";

type WorkspaceMcpToolResult = { readonly status?: string } & object;

export type WorkspaceMcpServices =
  | SandboxRegistry
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | ModelCatalog
  | IntegrationConnect
  | HostedEnvironment
  | LinearApp
  | SentryApp
  | SlackBot
  | SlackApp
  | DiscordServer
  | PageLinks;

type WorkspaceMcpToolServices = WorkspaceMcpServices | AgentBrowser | AgentSandbox | SandboxDesktop;

export interface WorkspaceMcpCallContext {
  readonly sandbox: InboxSandboxDoor;
  readonly callKey: Effect.Effect<string, StoreFailure, DatabaseServices>;
  readonly seams: AgentDoorSeams;
}

interface DoorContext extends WorkspaceMcpCallContext {
  readonly standing: AgentStanding;
  readonly viewer: Option.Option<AgentViewer>;
}

export type McpContent =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image" | "audio"; readonly data: string; readonly mimeType: string };

type Door = (
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  context: DoorContext,
) => Effect.Effect<WorkspaceMcpToolResult, StoreFailure, WorkspaceMcpToolServices>;

const LOADS_FIRST_FOR = {
  EVERY_AGENT: "every-agent",
  CODER: "coder",
  MANAGER: "manager",
} as const;

type LoadsFirstFor = (typeof LOADS_FIRST_FOR)[keyof typeof LOADS_FIRST_FOR];

export interface CatalogTool<Name extends string = string> {
  readonly name: Name;
  readonly description: string;
  readonly input: Schema.Top;
  readonly inputSchema: object;
  readonly gates?: readonly ToolGate[];
  readonly loadsFirstFor?: LoadsFirstFor;
  readonly closedFor?: readonly { readonly gate: ToolGate; readonly refusal: string }[];
  readonly run: Door;
  readonly content?: (result: WorkspaceMcpToolResult) => readonly McpContent[];
  readonly watched?: (result: WorkspaceMcpToolResult) => UnparsedWireValue | undefined;
  readonly refused?: (words: string) => WorkspaceMcpToolResult;
  readonly linkedKeys?: ReadonlySet<string>;
  readonly refusedKeys?: readonly string[];
  readonly renamed?: (input: UnparsedWireValue) => UnparsedWireValue;
  readonly variant?: (open: ReadonlySet<ToolGate>) => ToolSpec<string>;
}

interface ToolSpec<Name extends string> {
  readonly name: Name;
  readonly description: string;
  readonly inputSchema: Schema.Top;
}

type Served = Pick<
  CatalogTool,
  | "gates"
  | "loadsFirstFor"
  | "closedFor"
  | "content"
  | "watched"
  | "refused"
  | "linkedKeys"
  | "refusedKeys"
  | "renamed"
  | "variant"
>;

function served<const Name extends string>(
  spec: ToolSpec<Name>,
  run: Door,
  options: Served = {},
): CatalogTool<Name> {
  return {
    name: spec.name,
    description: spec.description,
    input: spec.inputSchema,
    inputSchema: modelInputSchema(spec.inputSchema),
    run,
    ...options,
  };
}

type AgentToolRun = (
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) => Effect.Effect<WorkspaceMcpToolResult, never, WorkspaceMcpServices>;

function agentDoor(run: AgentToolRun): Door {
  return (_admitted, input, { seams, callKey, standing, sandbox }) => {
    if (Option.isNone(standing.agent)) {
      return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT));
    }

    const agent = standing.agent.value;

    return Effect.gen(function* () {
      const clientKey = yield* callKey;
      const agentSessionsAs = yield* sessionsRouter;

      const call: AgentCall = {
        caller: { kind: AGENT_CALLER.AGENT, agent },
        agentSessions: agentSessionsAs(agent.userId),
        agentSessionsAs,
        writer: seams.writer(),
        clientKey,
        summaryModel: seams.summaryModel,
      };

      return yield* run(call, input, sandbox);
    });
  };
}

function agentTool<const Name extends string>(
  spec: ToolSpec<Name>,
  run: AgentToolRun,
  options?: Served,
) {
  return served(spec, agentDoor(run), options);
}

function commentTool<const Name extends CommentToolName>(spec: ToolSpec<Name>, options?: Served) {
  return served(spec, (admitted, input) => runAgentComment(admitted, spec.name, input), options);
}

const isLooked = Schema.is(
  Schema.Struct({
    status: Schema.Literal(PICTURE_LOOK_STATUS.LOOKED),
    image: Schema.String,
    mediaType: pictureTypeSchema,
  }),
);

const LOOKED_TEXT: McpContent = {
  type: "text",
  text: JSON.stringify({ status: PICTURE_LOOK_STATUS.LOOKED }),
};

function lookedPictureContent(result: WorkspaceMcpToolResult): readonly McpContent[] {
  if (isLooked(result)) {
    return [LOOKED_TEXT, { type: "image", data: result.image, mimeType: result.mediaType }];
  }

  return [{ type: "text", text: JSON.stringify(result) }];
}

function browserContent(result: WorkspaceMcpToolResult): readonly McpContent[] {
  const output = unparsedWire(result);
  const shown = browserModelOutput(output);
  const text: McpContent = { type: "text", text: JSON.stringify(storedBrowserOutput(output)) };

  if (shown.type !== "content") return [text];

  const images = shown.value.flatMap((part): readonly McpContent[] =>
    part.type === "file" ? [{ type: "image", data: part.data.data, mimeType: part.mediaType }] : [],
  );

  return [text, ...images];
}

function computerContent(result: WorkspaceMcpToolResult): readonly McpContent[] {
  const output = unparsedWire(result);
  const text: McpContent = { type: "text", text: JSON.stringify(storedComputerOutput(output)) };
  const shot = computerScreenshot(output);

  return shot === undefined
    ? [text]
    : [text, { type: "image", data: shot.data, mimeType: shot.mime }];
}

function runAgentBrowser(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  { standing }: DoorContext,
) {
  const session = admitted.runtimeSessionId;

  if (Option.exists(standing.agent, hostsNoBrowser)) {
    return Effect.succeed(browserNotRun(BROWSER_TOOL_REFUSAL.UNSUPPORTED));
  }

  if (session === undefined) return Effect.succeed(browserNotRun(BROWSER_TOOL_REFUSAL.NO_SANDBOX));

  const call = {
    browserSession: session,
    conversationId: admitted.target.conversationId,
    transcript: admitted.target,
  };

  return runBrowserTool(call, input);
}

function runTurnCappedEditDescription(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) {
  const { userId, conversationId } = admitted.target;
  const requested = requestedNotes(input);

  return Effect.acquireUseRelease(
    reserveTurnDescriptionNotes(userId, conversationId, requested),
    (turn) => {
      if (Option.isSome(turn)) {
        return runAgentEditDescription(admitted, input, turn.value.taken - requested, sandbox);
      }

      return requested > 0
        ? Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.NO_TURN))
        : runAgentEditDescription(admitted, input, 0, sandbox);
    },
    (turn, exit) => {
      if (Option.isNone(turn)) return Effect.void;
      const answer = Exit.isSuccess(exit) ? exit.value : undefined;
      const saved = answer?.status === ACTION_RESULT_STATUS.ACCEPTED ? answer.taken : 0;

      return settleTurnDescriptionNotes(userId, turn.value.turnId, requested, saved).pipe(
        Effect.tapError(logStoreFailure),
        Effect.ignore,
      );
    },
  ).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() =>
      Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.UNAVAILABLE)),
    ),
  );
}

function portTool<const Name extends string>(
  spec: ToolSpec<Name>,
  run: (
    reach: PortsReach,
    input: UnparsedWireValue,
  ) => Effect.Effect<WorkspaceMcpToolResult, never, WorkspaceMcpToolServices>,
  options: Served = {},
) {
  const door: Door = (_admitted, input, { standing }) => {
    if (Option.isNone(standing.agent)) {
      return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT));
    }

    const { userId, id } = standing.agent.value;

    return Effect.flatMap(memberDb(userId), (db) => run({ db, agentId: id }, input));
  };

  return served(spec, door, {
    ...options,
    gates: [TOOL_GATE.SANDBOX, ...(options.gates ?? [])],
  });
}

function setupTool<const Name extends string>(
  spec: ToolSpec<Name>,
  run: (
    reach: SetupReach,
    input: UnparsedWireValue,
  ) => Effect.Effect<WorkspaceMcpToolResult, never, WorkspaceMcpToolServices>,
  options: Served = {},
) {
  const door: Door = (_admitted, input, { standing }) => {
    if (Option.isNone(standing.agent)) {
      return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT));
    }

    const { userId, organizationId, repository } = standing.agent.value;

    return run({ userId, workspaceId: organizationId, repository }, input);
  };

  return served(spec, door, {
    ...options,
    gates: [TOOL_GATE.SANDBOX, ...(options.gates ?? [])],
  });
}

const LOADED: Served = { loadsFirstFor: LOADS_FIRST_FOR.EVERY_AGENT };

const CODER_LOADED: Served = { loadsFirstFor: LOADS_FIRST_FOR.CODER };

const MANAGER_LOADED: Served = { loadsFirstFor: LOADS_FIRST_FOR.MANAGER };

const SLACK_BOT: Served = { gates: [TOOL_GATE.SLACK] };

const DISCORD_SERVER: Served = { gates: [TOOL_GATE.MANAGER, TOOL_GATE.DISCORD] };

const PUBLIC_ONLY = {
  closedFor: [
    {
      gate: TOOL_GATE.PRIVATE_MANAGER,
      refusal:
        "Not run: a Manager with limited access and the agents on its tasks change nothing the workspace shares and send nothing outside it.",
    },
  ],
} as const satisfies Served;

const CODER_ONLY = {
  closedFor: [
    {
      gate: TOOL_GATE.MANAGER,
      refusal: "Not run: a Manager opens no pull request of its own; start a coding agent for it.",
    },
  ],
} as const satisfies Served;

const SENT_TEXT: ReadonlySet<string> = new Set(["text"]);

const POSTED_BODY: ReadonlySet<string> = new Set(["body"]);

const keysOf = (retired: readonly { readonly key: string }[]) => retired.map(({ key }) => key);

const BROWSER_GATES = [TOOL_GATE.TASK, TOOL_GATE.SANDBOX] as const;

const SETUP_WRITE = { ...PUBLIC_ONLY, gates: [TOOL_GATE.SETUP_MANAGER] } as const satisfies Served;

const CATALOG = [
  served(
    INBOX_TOOLS.POST,
    (admitted, input, { sandbox }) =>
      runAgentInbox(admitted, { tool: INBOX_TOOL.POST, input, sandbox }),
    {
      ...CODER_LOADED,
      gates: OWN_THREAD_GATES,
      linkedKeys: POSTED_BODY,
      closedFor: [
        {
          gate: TOOL_GATE.MANAGER,
          refusal: `Not run: Managers reach people in their chat with ${SEND_TO_USER_TOOL.name} instead of ${INBOX_TOOL.POST}.`,
        },
      ],
      variant: (open) =>
        postThreadToolOf({
          slackOn: open.has(TOOL_GATE.SLACK) && !open.has(TOOL_GATE.PRIVATE_MANAGER),
        }),
    },
  ),
  served(INBOX_TOOLS.LIST, (admitted, input) =>
    runAgentInbox(admitted, { tool: INBOX_TOOL.LIST, input }),
  ),
  served(INBOX_TOOLS.READ, (admitted, input) =>
    runAgentInbox(admitted, { tool: INBOX_TOOL.READ, input }),
  ),
  served(
    INBOX_TOOLS.WITHDRAW,
    (admitted, input) => runAgentInbox(admitted, { tool: INBOX_TOOL.WITHDRAW, input }),
    {
      gates: OWN_THREAD_GATES,
      variant: (open) => withdrawToolOf(open.has(TOOL_GATE.MANAGER)),
    },
  ),
  served(OPEN_PULL_REQUEST_TOOL, (admitted, input) => runAgentOpenPullRequest(admitted, input), {
    ...CODER_ONLY,
    variant: (open) => openPullRequestToolOf(open.has(TOOL_GATE.PRIVATE_MANAGER)),
  }),
  served(
    PULL_REQUEST_EVIDENCE_TOOL,
    (admitted, input, { sandbox }) => runAgentPostPullRequestEvidence(admitted, input, sandbox),
    CODER_ONLY,
  ),
  served(
    EDIT_DESCRIPTION_TOOL,
    (admitted, input, { sandbox }) => runTurnCappedEditDescription(admitted, input, sandbox),
    CODER_LOADED,
  ),
  served(
    LOOK_AT_PICTURE_TOOL,
    (admitted, input, { sandbox }) => runAgentLookAtPicture(admitted, input, sandbox),
    {
      content: lookedPictureContent,
      refused: pictureNotLooked,
    },
  ),
  served(
    SHOW_MEDIA_TOOL,
    (admitted, input, { sandbox }) => runAgentShowMedia(admitted, input, sandbox),
    { variant: (open) => showMediaToolOf(open.has(TOOL_GATE.MANAGER)) },
  ),
  served(
    CODER_SHOW_PAGE_TOOL,
    (admitted, input, { sandbox }) => runAgentShowPage(admitted, input, sandbox),
    { variant: (open) => showPageToolOf(open.has(TOOL_GATE.MANAGER)) },
  ),
  agentTool(READ_PAGE_TOOL, runReadPage),
  agentTool(START_AGENT_TOOL, runStartAgent, {
    ...MANAGER_LOADED,
    refusedKeys: keysOf(RETIRED_START_KEYS),
  }),
  agentTool(STOP_AGENT_TOOL, runStopAgent),
  agentTool(LIST_AGENTS_TOOL, runListAgents, {
    ...MANAGER_LOADED,
    refusedKeys: keysOf(RETIRED_LIST_KEYS),
  }),
  agentTool(CODER_READ_AGENT_TOOL, runReadAgent, MANAGER_LOADED),
  agentTool(READ_AGENT_CHANGES_TOOL, runReadAgentChanges),
  agentTool(MESSAGE_AGENT_TOOL, runMessageAgent, {
    ...LOADED,
    linkedKeys: SENT_TEXT,
    refusedKeys: ["message"],
  }),
  agentTool(REACT_TO_AGENT_TOOL, runReactToAgent, MANAGER_LOADED),
  agentTool(UPDATE_AGENT_TOOL, runUpdateAgent),
  agentTool(ARCHIVE_AGENT_TOOL, runArchiveAgent),
  agentTool(UNARCHIVE_AGENT_TOOL, runUnarchiveAgent),
  agentTool(LIST_MODELS_TOOL, runListModels),
  served(LIST_MACHINES_TOOL, (admitted, input, { standing }) =>
    Option.isNone(standing.agent)
      ? Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT))
      : runAgentListMachines(standing.agent.value, admitted.target, input),
  ),
  agentTool(LIST_TASKS_TOOL, runListTasks),
  agentTool(READ_TASK_TOOL, runReadTask, LOADED),
  agentTool(CREATE_TASK_TOOL, runCreateTask, { refusedKeys: ["plan", "relation"] }),
  agentTool(UPDATE_TASK_TOOL, runUpdateTask, { ...LOADED, refusedKeys: ["archived"] }),
  agentTool(CREATE_SECTION_TOOL, runCreateSection),
  agentTool(DELETE_SECTION_TOOL, runDeleteSection),
  agentTool(LIST_WORKSPACE_MEMBERS_TOOL, runListWorkspaceMembers),
  agentTool(LIST_AUTOMATIONS_TOOL, runListAutomations),
  agentTool(SAVE_AUTOMATION_TOOL, runSaveOrProposeAutomation),
  agentTool(DELETE_AUTOMATION_TOOL, runDeleteAutomation),
  agentTool(RUN_AUTOMATION_TOOL, runRunAutomation),
  agentTool(SAVE_MEMORY_TOOL, runAgentRemember, {
    variant: (open) =>
      saveMemoryToolOf({
        manager: open.has(TOOL_GATE.MANAGER),
        privateSide: open.has(TOOL_GATE.PRIVATE_MANAGER),
      }),
  }),
  agentTool(SEARCH_MEMORY_TOOL, runAgentRecall, MANAGER_LOADED),
  agentTool(LIST_MEMORIES_TOOL, runAgentListMemories),
  agentTool(FORGET_MEMORY_TOOL, runAgentForget),
  agentTool(READ_WORKING_BOARD_TOOL, runReadWorkingBoard, { gates: [TOOL_GATE.MANAGER] }),
  agentTool(UPDATE_WORKING_BOARD_TOOL, runUpdateWorkingBoard, { gates: [TOOL_GATE.MANAGER] }),
  commentTool(READ_COMMENTS_TOOL),
  commentTool(REPLY_TO_COMMENT_TOOL),
  commentTool(UPDATE_COMMENT_TOOL),
  served(RUN_ON_MAC_TOOL, (admitted, input) => runOnMacTool(admitted.target, input), {
    refused: machineCommandNotRun,
  }),
  served(
    COMPUTER_TOOL,
    (admitted, input, { sandbox, standing }) =>
      runComputerTool(
        {
          target: admitted.target,
          sandbox,
          ...(standing.open.has(TOOL_GATE.SANDBOX) && admitted.runtimeSessionId !== undefined
            ? { sandboxSession: admitted.runtimeSessionId }
            : undefined),
        },
        input,
      ),
    {
      content: computerContent,
      watched: (result) => computerWatched(unparsedWire(result)),
      refused: machineCommandNotRun,
      variant: (open) =>
        computerToolOf({
          sandbox: open.has(TOOL_GATE.SANDBOX),
          browser: BROWSER_GATES.every((gate) => open.has(gate)),
        }),
    },
  ),
  served(BROWSER_TOOL, runAgentBrowser, {
    gates: BROWSER_GATES,
    content: browserContent,
    refused: browserNotRun,
  }),
  portTool(LIST_PORTS_TOOL, runListPorts, {
    variant: (open) => listPortsToolOf(open.has(TOOL_GATE.PREVIEW_LINKS)),
  }),
  portTool(SHARE_PORT_TOOL, runSharePort, { gates: [TOOL_GATE.PREVIEW_LINKS] }),
  setupTool(READ_SANDBOX_SETUP_TOOL, runReadSandboxSetup),
  setupTool(EDIT_SANDBOX_SETUP_TOOL, runEditSandboxSetup, SETUP_WRITE),
  setupTool(EDIT_RUN_ACTION_TOOL, runEditRunAction, SETUP_WRITE),
  agentTool(LIST_SLACK_CHANNELS_TOOL, runListSlackChannels, SLACK_BOT),
  agentTool(SEND_SLACK_MESSAGE_TOOL, runSendSlackMessage, {
    ...PUBLIC_ONLY,
    gates: [TOOL_GATE.SLACK, TOOL_GATE.UNMANAGED],
    linkedKeys: SENT_TEXT,
    variant: (open) => sendSlackMessageToolOf(open.has(TOOL_GATE.CHIEF_OF_STAFF)),
  }),
  agentTool(READ_SLACK_TOOL, runReadSlack, SLACK_BOT),
  agentTool(REACT_SLACK_TOOL, runReactSlack, SLACK_BOT),
  agentTool(LIST_DISCORD_CHANNELS_TOOL, runListDiscordChannels, DISCORD_SERVER),
  agentTool(READ_DISCORD_TOOL, runReadDiscord, DISCORD_SERVER),
  agentTool(DRAFT_MCP_SERVER_TOOL, runDraftMcpServer, PUBLIC_ONLY),
  agentTool(SEND_FEEDBACK_TOOL, runSendFeedback, { ...PUBLIC_ONLY, gates: [TOOL_GATE.UNMANAGED] }),
  agentTool(SCHEDULE_WAKEUP_TOOL, runScheduleWakeup, {
    refusedKeys: keysOf(CLAUDE_CODE_KEYS),
  }),
  agentTool(SEND_TO_USER_TOOL, runSendToUser, {
    ...LOADED,
    linkedKeys: SENT_TEXT,
    refusedKeys: RETIRED_SEND_KEYS,
    renamed: withOldKeysRead,
    gates: [TOOL_GATE.MANAGER],
  }),
  agentTool(READ_CHAT_MESSAGES_TOOL, runReadChatMessages, { gates: [TOOL_GATE.MANAGER] }),
  agentTool(READ_CHAT_THREAD_TOOL, runReadChatThread, { ...LOADED, gates: [TOOL_GATE.MANAGER] }),
  agentTool(SEARCH_CHAT_TOOL, runSearchChat, { gates: [TOOL_GATE.MANAGER] }),
  agentTool(REACT_CHAT_TOOL, runReactChat, { ...LOADED, gates: [TOOL_GATE.MANAGER] }),
  agentTool(EDIT_CHAT_TOOL, runEditChat, { gates: [TOOL_GATE.MANAGER], linkedKeys: SENT_TEXT }),
  agentTool(CREATE_MANAGER_TOOL, runCreateOrProposeManager, {
    ...PUBLIC_ONLY,
    refusedKeys: ["message"],
    renamed: (input) => (isRecord(input) ? withSharedWithNamed(input) : input),
    gates: [TOOL_GATE.MANAGER],
  }),
  agentTool(SETTINGS_TOOL, runSettings, {
    ...PUBLIC_ONLY,
    variant: (open) => settingsToolOf(open.has(TOOL_GATE.MANAGER)),
  }),
  agentTool(LIST_OPEN_ASKS_TOOL, runListOpenAsks, { gates: [TOOL_GATE.CHIEF_OF_STAFF] }),
  agentTool(SKILLS_TOOL, runSkills, { ...PUBLIC_ONLY, gates: [TOOL_GATE.MANAGER] }),
  agentTool(WORKSPACE_SETUP_TOOL, runWorkspaceSetup, {
    ...PUBLIC_ONLY,
    gates: [TOOL_GATE.MANAGER],
  }),
] as const;

export type ServedTool = (typeof CATALOG)[number]["name"];

export const TOOL_CATALOG: ReadonlyMap<ServedTool, CatalogTool<ServedTool>> = new Map(
  CATALOG.map((tool) => [tool.name, tool]),
);

const SERVED_NAMES: ReadonlySet<string> = new Set(TOOL_CATALOG.keys());

export function isServedTool(name: string): name is ServedTool {
  return SERVED_NAMES.has(name);
}

function shutRefusal(tool: CatalogTool, standing: AgentStanding): string | undefined {
  const closed = tool.closedFor?.find(({ gate }) => standing.open.has(gate));

  if (closed !== undefined) return closed.refusal;

  const gate = tool.gates?.find((each) => !standing.open.has(each));

  return gate === undefined ? undefined : GATES[gate].refusal;
}

export function offers(standing: AgentStanding, tool: ServedTool): boolean {
  const served = TOOL_CATALOG.get(tool);

  return served === undefined || shutRefusal(served, standing) === undefined;
}

export function listedTool(
  tool: CatalogTool,
  standing: AgentStanding,
): Pick<CatalogTool, "description" | "inputSchema"> {
  if (tool.variant === undefined) return tool;
  const spec = tool.variant(standing.open);

  return { description: spec.description, inputSchema: modelInputSchema(spec.inputSchema) };
}

export function loadsFirst(tool: CatalogTool, standing: AgentStanding): boolean {
  const { loadsFirstFor } = tool;

  if (loadsFirstFor === undefined) return false;

  const own = standing.open.has(TOOL_GATE.MANAGER)
    ? LOADS_FIRST_FOR.MANAGER
    : LOADS_FIRST_FOR.CODER;

  return loadsFirstFor === LOADS_FIRST_FOR.EVERY_AGENT || loadsFirstFor === own;
}

export function offeredTools(standing: AgentStanding): readonly CatalogTool<ServedTool>[] {
  return [...TOOL_CATALOG.values()].filter((tool) => offers(standing, tool.name));
}

const NOT_DONE_PREFIX = "not-";

const REFUSED_STATUSES: ReadonlySet<string> = new Set([
  ACTION_RESULT_STATUS.REJECTED,
  ACTION_RESULT_STATUS.UNSUPPORTED,
]);

function refusedByDoor(result: WorkspaceMcpToolResult): boolean {
  const { status } = result;

  return (
    status !== undefined && (REFUSED_STATUSES.has(status) || status.startsWith(NOT_DONE_PREFIX))
  );
}

export interface ToolCallAnswer {
  readonly result: WorkspaceMcpToolResult;
  readonly content: readonly McpContent[];
  readonly isError: boolean;
  readonly watched?: UnparsedWireValue;
}

function refusalResult(tool: CatalogTool, refusal: string): WorkspaceMcpToolResult {
  const rejected = { status: ACTION_RESULT_STATUS.REJECTED, reason: refusal };

  return tool.refused?.(refusal) ?? rejected;
}

function answerOf(tool: CatalogTool, result: WorkspaceMcpToolResult): ToolCallAnswer {
  const watched = tool.watched?.(result);

  return {
    result,
    content: tool.content?.(result) ?? [{ type: "text", text: JSON.stringify(result) }],
    isError: refusedByDoor(result),
    ...(watched === undefined ? undefined : { watched }),
  };
}

export function callTool(
  admitted: AdmittedConversation,
  name: ServedTool,
  sent: UnparsedWireValue,
  context: WorkspaceMcpCallContext,
): Effect.Effect<ToolCallAnswer, StoreFailure, WorkspaceMcpToolServices> {
  const tool = TOOL_CATALOG.get(name);

  if (tool === undefined) return Effect.die(new Error(`${name} has no catalog entry`));
  const input = tool.renamed?.(sent) ?? sent;

  return Effect.flatMap(standingOf(admitted, tool.gates ?? []), (standing) => {
    const { inputSchema } = tool.variant?.(standing.open) ?? { inputSchema: tool.input };

    const refusal =
      shutRefusal(tool, standing) ??
      unknownKeysRefusal(tool.name, inputSchema, input, tool.refusedKeys);

    if (refusal !== undefined) {
      return Effect.succeed(answerOf(tool, refusalResult(tool, refusal)));
    }

    return Effect.gen(function* () {
      const checked = yield* linkChecked(tool, standing, input);

      if (Result.isFailure(checked)) {
        return answerOf(tool, refusalResult(tool, `Not done: ${checked.failure}`));
      }

      const viewer = Option.map(standing.agent, agentViewer);

      return answerOf(
        tool,
        yield* tool.run(admitted, checked.success, { ...context, standing, viewer }),
      );
    });
  });
}

function linkChecked(tool: CatalogTool, standing: AgentStanding, input: UnparsedWireValue) {
  if (tool.linkedKeys === undefined || Option.isNone(standing.agent)) {
    return Effect.succeed(Result.succeed(input));
  }

  const { userId, organizationId } = standing.agent.value;

  return linkCheckedInput({ userId, workspaceId: organizationId }, tool.linkedKeys, input);
}
