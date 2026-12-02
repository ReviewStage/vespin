/**
 * catalog.ts -- every tool of ours an agent is served, declared once: its words, its schema, its gate, and its door.
 *
 * Claude Code and Codex keep their harness's own shell, files, todos, and
 * subagents; what touches the app reaches the agent as a tool of our MCP
 * server (`../workspace-mcp/app.ts`), and this catalog is that server's
 * every tool. Each is declared once here: the name, the description, and
 * the input schema its tool file declares; the gates it stands behind, if
 * any (`gates.ts`); whether Claude Code loads it from the first turn; the
 * door it runs through (`../coder-host/inbox-door.ts` for the inbox, the
 * agent tools' own runs for the workspace's agents, tasks, automations, and
 * memory, `../coder-host/agent-doors.ts` for the rest); and, for the tools whose
 * answer is a picture, how it is shown. A door is reached directly rather
 * than through the coder host, whose composition the web function serving
 * the server does not bundle.
 *
 * What an agent is offered is read from here alone (`offeredTools`): the
 * server's `tools/list` and the agent's MCP popover both ask it, so neither
 * can name a tool the other does not. A call is answered through here as
 * well (`callTool`): one of a tool left off an agent's list, which a harness
 * may make anyway, is refused in its gate's words before its door is run.
 *
 * `browser` drives the Chromium in the agent's own sandbox, found by the
 * session the sandbox is tagged with (`admitted.runtimeSessionId`), its
 * tabs kept under the agent's own conversation; its
 * screenshots reach the agent as images, which the transcript leaves out.
 * `list_ports` and `share_port` reach the same sandbox through the one
 * ports operation the member's own controls run (`../agent-ports.ts`), as
 * the agent's starter.
 *
 * Left out, beside the harness's own shell, files, todos, waiting,
 * subagents, skills, and web reads: the retired runtime's `connection_search` and
 * `connection_execute`, since each integration the agent is handed is an
 * MCP server of its own beside ours (`../workspace-mcp/app.ts`). Waiting
 * is ours on every harness: `schedule_wakeup` books it, and a delayed queue
 * message delivers it (`../coder-host/agent-wakeups.ts`), so a waiting
 * agent's sandbox stops as any idle one does; Claude Code's own
 * `ScheduleWakeup` is denied its CLI (`@repo/agent-runner`'s
 * `CLAUDE_CODE_TOOLS`).
 *
 * Two things the retired runtime's tool files kept in the session's own state are kept
 * otherwise here, since the server keeps no session: a call's id, which the
 * agent tools key a start or a message on, is the key the store holds for the
 * agent's conversation, the tool, and the input within a window
 * (`../workspace-mcp/call-key.ts`), so the call a harness retries after a
 * timeout starts or sends once; and the turn's
 * count of description notes is kept on the running turn's row in the store
 * (`runTurnCappedEditDescription`), so the cap holds per turn.
 */

import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  reserveTurnDescriptionNotes,
  settleTurnDescriptionNotes,
} from "@repo/database/models/agent-store";
import { INBOX_TOOL } from "@repo/features/inbox-wire";
import { pictureTypeSchema } from "@repo/features/picture-wire";
import type { Sandbox } from "@repo/sandbox";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import { Effect, Exit, Option, Schema } from "effect";
import type { HttpClient } from "effect/http";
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
import type { SlackBot } from "../../slack/slack-bot.js";
import { runSendSlackMessage, SEND_SLACK_MESSAGE_TOOL } from "../../slack/slack-message-tool.js";
import {
  type CommentToolName,
  READ_COMMENTS_TOOL,
  REPLY_TO_COMMENT_TOOL,
  UPDATE_COMMENT_TOOL,
} from "../../tasks/comment-tools.js";
import { CODER_SHOW_PAGE_TOOL } from "../../tasks/page-tool.js";
import {
  LOOK_AT_PICTURE_TOOL,
  lookNamedOnly,
  PICTURE_LOOK_STATUS,
  pictureNotLooked,
} from "../../tasks/picture-look.js";
import type { SentryApp } from "../../triggers/sentry/sentry-app-config.js";
import { READ_AGENT_CHANGES_TOOL, runReadAgentChanges } from "../agent-changes-tool.js";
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
import {
  CREATE_AUTOMATION_TOOL,
  DELETE_AUTOMATION_TOOL,
  LIST_AUTOMATIONS_TOOL,
  RUN_AUTOMATION_TOOL,
  runCreateAutomation,
  runDeleteAutomation,
  runListAutomations,
  runRunAutomation,
  runUpdateAutomation,
  UPDATE_AUTOMATION_TOOL,
} from "../automation-tools.js";
import type { AgentBrowser } from "../browser/agent-browser.js";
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
  REACT_CHAT_TOOL,
  READ_CHAT_MESSAGES_TOOL,
  READ_CHAT_THREAD_TOOL,
  runReactChat,
  runReadChatMessages,
  runReadChatThread,
  runSearchChat,
  SEARCH_CHAT_TOOL,
} from "../coder-host/manager-chat-tools.js";
import { CREATE_MANAGER_TOOL, runCreateManager } from "../coder-host/manager-create.js";
import { OPEN_PULL_REQUEST_TOOL } from "../coder-host/pull-request.js";
import { PULL_REQUEST_EVIDENCE_TOOL } from "../coder-host/pull-request-evidence.js";
import { sessionsRouter } from "../coder-host/runtime-sessions.js";
import {
  MANAGER_POST_THREAD_TOOL,
  runManagerPost,
  runSendToUser,
  SEND_TO_USER_TOOL,
  sendToUserToolOf,
} from "../coder-host/send-to-user-tool.js";
import { SHOW_MEDIA_TOOL } from "../coder-host/show-media.js";
import { runScheduleWakeup, SCHEDULE_WAKEUP_TOOL } from "../coder-host/wakeup-tool.js";
import {
  COMPUTER_TOOL,
  computerScreenshot,
  computerWatched,
  runComputerTool,
  storedComputerOutput,
} from "../computer-tool.js";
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
  type PortsReach,
  runListPorts,
  runSharePort,
  SHARE_PORT_TOOL,
} from "../port-tools.js";
import { ADD_SUGGESTION_TOOL, runAddSuggestion } from "../reply-buttons/add-suggestion.js";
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
import {
  CREATE_SECTION_TOOL,
  DELETE_SECTION_TOOL,
  runCreateSection,
  runDeleteSection,
} from "../task-section-tools.js";
import { CREATE_TASK_TOOL, READ_TASK_TOOL, runCreateTask, runReadTask } from "../task-tools.js";
import type { AgentSandbox } from "../terminal/agent-sandbox.js";
import type { ExperimentsOn } from "../workspace-experiment-on.js";
import { LIST_WORKSPACE_MEMBERS_TOOL, runListWorkspaceMembers } from "../workspace-member-tool.js";
import {
  type AgentStanding,
  GATES,
  OWN_THREAD_GATES,
  standingOf,
  TOOL_GATE,
  type ToolGate,
} from "./gates.js";

/** What a door answers: the tool's own result, the value the model is handed. */
export type WorkspaceMcpToolResult = { readonly status?: string } & object;

/** What the doors run against, every one of which a web function's runtime provides. */
export type WorkspaceMcpServices =
  | Sandbox
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | ModelCatalog
  | IntegrationConnect
  | HostedEnvironment
  | SentryApp
  | SlackBot
  | PageLinks;

/** What a tool runs against: the doors' services, and the agent's browser and sandbox, which the server provides itself (`../workspace-mcp/app.ts`). */
type WorkspaceMcpToolServices = WorkspaceMcpServices | AgentBrowser | AgentSandbox;

/** What a call carries beside its input: the door to the agent's sandbox, where a tool reads a file the agent names by its path; the key it runs under, read from the store by the tools that key a row on it (`../workspace-mcp/call-key.ts`); and the seams the doors that reach an agent's sessions or the store's writer read. */
export interface WorkspaceMcpCallContext {
  readonly sandbox: InboxSandboxDoor;
  readonly callKey: Effect.Effect<string, StoreFailure, DatabaseServices>;
  readonly seams: AgentDoorSeams;
}

/** What a door runs with beside its input: the call's context, and where the agent stands against the gates, read once for the call (`callTool`). */
interface DoorContext extends WorkspaceMcpCallContext {
  readonly standing: AgentStanding;
}

/** One block of an MCP tool result: text, or an image or a sound as base64 with its type. */
export type McpContent =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image" | "audio"; readonly data: string; readonly mimeType: string };

/** Runs one call through a tool's door, as the agent's admitted conversation. */
type Door = (
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  context: DoorContext,
) => Effect.Effect<WorkspaceMcpToolResult, unknown, WorkspaceMcpToolServices>;

/** One tool as the catalog declares it. */
export interface CatalogTool<Name extends string = string> {
  readonly name: Name;
  readonly description: string;
  /** The input schema as JSON Schema, emitted from the tool file's own. */
  readonly inputSchema: object;
  /** The gates the tool stands behind, each of which must open to the agent; a tool with none is offered every agent. */
  readonly gates?: readonly ToolGate[];
  /**
   * Whether Claude Code lists it in its prompt from the first turn rather
   * than deferring it behind its tool search, where the first call of each
   * costs a `ToolSearch` step first. Note that every tool loaded so costs its
   * definition on every turn, so the rarely called ones (`look_at_picture`,
   * the automations, the sections) stay deferred.
   */
  readonly alwaysLoad?: true;
  readonly run: Door;
  /** How a result is shown to the agent, where it is more than its JSON: a picture as an image. */
  readonly content?: (result: WorkspaceMcpToolResult) => readonly McpContent[];
  /** What of a result the transcript keeps for the people watching and the agent is never shown, carried in its `_meta` (`WORKSPACE_MCP_WATCHED_META`); none where it holds none. */
  readonly watched?: (result: WorkspaceMcpToolResult) => UnparsedWireValue | undefined;
  /** How a call its gate shuts is answered, given the gate's words, where its door's refusal is no `rejected` with them (`gateRefusal`). */
  readonly refused?: (words: string) => WorkspaceMcpToolResult;
  /** The tool's words and input in the words of the agent's workspace's experiments and the gates open to it, where they name one (`listedTool`); none for a tool whose words name none. */
  readonly variant?: (experiments: ExperimentsOn, open: ReadonlySet<ToolGate>) => ToolSpec<string>;
}

/** A tool as its tool file declares it: its name, its words, and its input schema. */
interface ToolSpec<Name extends string> {
  readonly name: Name;
  readonly description: string;
  readonly inputSchema: Schema.Top;
}

/** What of a tool the catalog declares beside its spec and its door. */
type Served = Pick<
  CatalogTool,
  "gates" | "alwaysLoad" | "content" | "watched" | "refused" | "variant"
>;

function served<const Name extends string>(
  spec: ToolSpec<Name>,
  run: Door,
  options: Served = {},
): CatalogTool<Name> {
  return {
    name: spec.name,
    description: spec.description,
    inputSchema: emitJsonSchema(spec.inputSchema),
    run,
    ...options,
  };
}

/** One of the agent tools about the workspace's agents and tasks (`../agent-tools.ts`), run under the call the agent makes. */
type AgentToolRun = (
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) => Effect.Effect<WorkspaceMcpToolResult, never, WorkspaceMcpServices>;

/**
 * The door of a tool about the workspace's agents and tasks, run as the
 * agent the conversation is, under the call's key: a message or a start
 * keyed on it, which reach the agents' sessions as the deployment acting for
 * this agent's starter, with the door to its sandbox, where a tool reads a
 * file the agent names by its path. Note that the agent is the standing's own
 * row, read once for the call, and that an agent whose row is gone is refused
 * before its key is read.
 */
function agentDoor(run: AgentToolRun): Door {
  return (_admitted, input, { seams, callKey, standing, sandbox }) => {
    if (Option.isNone(standing.agent)) {
      return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT));
    }

    const agent = standing.agent.value;

    return Effect.gen(function* () {
      const clientKey = yield* callKey;
      // Each agent the tools reach is answered by the runtime its conversation runs on (`../coder-host/runtime-sessions.ts`).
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

/** A tool about the workspace's agents and tasks, run through its agent door (`agentDoor`). */
function agentTool<const Name extends string>(
  spec: ToolSpec<Name>,
  run: AgentToolRun,
  options?: Served,
) {
  return served(spec, agentDoor(run), options);
}

/** A Manager's `inbox_post`, run under the call's key as `chat_send` with its ask, or on a thread it posted before it asked in its chat (`runManagerPost`). */
const managerPostDoor = agentDoor(runManagerPost);

/**
 * `inbox_post`'s door: a coder's post is its thread under its key; a
 * Manager's is a message of its chat carrying its ask, as `chat_send`'s ask
 * is, but on a thread it posted before, since a session begun before that
 * ask still calls this.
 */
const postThreadDoor: Door = (admitted, input, context) =>
  context.standing.open.has(TOOL_GATE.MANAGER)
    ? managerPostDoor(admitted, input, context)
    : runAgentInbox(admitted, { tool: INBOX_TOOL.POST, input, sandbox: context.sandbox });

/** A tool of the comment threads, run through the comment door. */
function commentTool<const Name extends CommentToolName>(spec: ToolSpec<Name>, options?: Served) {
  return served(spec, (admitted, input) => runAgentComment(admitted, spec.name, input), options);
}

/** A look that answered a picture: its bytes as base64 and an image's type, never a video's, which no model is handed. */
const isLooked = Schema.is(
  Schema.Struct({
    status: Schema.Literal(PICTURE_LOOK_STATUS.LOOKED),
    image: Schema.String,
    mediaType: pictureTypeSchema,
  }),
);

/**
 * A look's text block where it looked: its status alone, as JSON. Note that
 * the transcript keeps the text blocks of a tool of ours alone
 * (`../native-events/claude-code-moments.ts`), so this is what a look is
 * stored as.
 */
const LOOKED_TEXT: McpContent = {
  type: "text",
  text: JSON.stringify({ status: PICTURE_LOOK_STATUS.LOOKED }),
};

/** What the agent is shown of a look: its status and the picture itself, as an image, where it looked; its JSON otherwise. */
function lookedPictureContent(result: WorkspaceMcpToolResult): readonly McpContent[] {
  if (isLooked(result)) {
    return [LOOKED_TEXT, { type: "image", data: result.image, mimeType: result.mediaType }];
  }

  return [{ type: "text", text: JSON.stringify(lookNamedOnly(unparsedWire(result))) }];
}

/**
 * What the agent is shown of a browser call: its JSON with every
 * screenshot's base64 taken out and its kept full-size copy named by id
 * (`storedBrowserOutput`) as one text block, then each screenshot's
 * bounded copy as an image, in the order its steps name them. Note
 * that no caption stands between them, because the native transcript joins
 * the text blocks of a tool of ours and reads them as one JSON value
 * (`../native-events/runner-moments.ts`), so the one block keeps the result
 * whole there, the kept copies' ids among it for the window to draw.
 */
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

/**
 * What the agent is shown of a `computer` call: its JSON with the window's
 * base64 taken out and its kept full-size copy named by id
 * (`storedComputerOutput`) as one text block, then the window's bounded copy
 * as an image, on the same terms as a browser call's (`browserContent`).
 */
function computerContent(result: WorkspaceMcpToolResult): readonly McpContent[] {
  const output = unparsedWire(result);
  const text: McpContent = { type: "text", text: JSON.stringify(storedComputerOutput(output)) };
  const shot = computerScreenshot(output);

  return shot === undefined
    ? [text]
    : [text, { type: "image", data: shot.data, mimeType: shot.mime }];
}

/**
 * One `browser` call on the Chromium in the agent's own sandbox: the
 * sandbox tagged with the conversation's session, which is up, since the
 * agent calling runs in it. A conversation that records no session has no
 * sandbox to find, and runs nothing.
 */
function runAgentBrowser(admitted: AdmittedConversation, input: UnparsedWireValue) {
  const session = admitted.runtimeSessionId;

  if (session === undefined) return Effect.succeed(browserNotRun(BROWSER_TOOL_REFUSAL.NO_SANDBOX));

  const call = {
    browserSession: session,
    conversationId: admitted.target.conversationId,
    // Note that the native transcript is the conversation's own, so its screenshots are kept beside it.
    transcript: admitted.target,
    openSandbox: () => Promise.resolve(),
  };

  return runBrowserTool(call, input);
}

/**
 * One `edit_description` call under the turn's cap: its notes reserved against the
 * conversation's running turn in the store, the count before them handed to
 * the door, and the reservation settled to what
 * was taken once the door answers. A call that asks for notes before the
 * runner's events have recorded its turn is refused, to be tried again,
 * since there is no count yet to hold it to; one that asks for none has
 * nothing to count, and reaches the door. Note that the settle is the
 * reservation's release, because a call interrupted mid-save, by a Stop or a
 * request gone away, must not leave notes never taken counted for the rest
 * of the turn; the door itself stays interruptible, since its read of the
 * sandbox waits on no bound of its own. An interrupted call gives its whole
 * reservation back: a save it cut short rolls back, and one that had just
 * committed goes uncounted, which costs the cap one call's notes at most.
 * And a settle that fails is logged and the door's answer stands, because
 * the notes are saved by then and a retry would take them twice, so the
 * turn only counts the reservation whole.
 */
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

/**
 * A tool on the ports of the agent's own sandbox, run as its starter on its
 * own id (`../port-tools.ts`), so it reaches the sandbox by the same rule
 * the starter's own controls do. Note that an agent whose row is gone is
 * refused before the sandbox is asked.
 */
function portTool<const Name extends string>(
  spec: ToolSpec<Name>,
  run: (
    reach: PortsReach,
    input: UnparsedWireValue,
  ) => Effect.Effect<WorkspaceMcpToolResult, never, WorkspaceMcpToolServices>,
) {
  const door: Door = (_admitted, input, { standing }) => {
    if (Option.isNone(standing.agent)) {
      return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT));
    }

    const { userId, id } = standing.agent.value;

    return run({ userId, agentId: id }, input);
  };

  return served(spec, door, { gates: [TOOL_GATE.SANDBOX] });
}

/**
 * A tool on the workspace's cloud setup, run as the agent's starter on its
 * own workspace and repository (`../sandbox-setup-tools.ts`), so it reads
 * and saves by the same rule the starter's own Settings does. Note that it
 * stands behind a repository and a sandbox of ours, since what it saves is
 * what the repository's cloud sandboxes run, and that an agent whose row is
 * gone is refused before the setup is asked.
 */
function setupTool<const Name extends string>(
  spec: ToolSpec<Name>,
  run: (
    reach: SetupReach,
    input: UnparsedWireValue,
  ) => Effect.Effect<WorkspaceMcpToolResult, never, WorkspaceMcpToolServices>,
) {
  const door: Door = (_admitted, input, { standing }) => {
    if (Option.isNone(standing.agent)) {
      return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT));
    }

    const { userId, organizationId, repository } = standing.agent.value;

    if (repository === null) return Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_REPOSITORY));

    return run({ userId, workspaceId: organizationId, repository }, input);
  };

  return served(spec, door, { gates: [TOOL_GATE.REPOSITORY, TOOL_GATE.SANDBOX] });
}

/** Loaded from the first turn (`CatalogTool`'s `alwaysLoad`). */
const LOADED: Served = { alwaysLoad: true };

/** Loaded from the first turn, behind the starter's Inbox. */
const INBOX_LOADED: Served = { ...LOADED, gates: [TOOL_GATE.INBOX] };

/** Loaded from the first turn, behind the starter's Inbox, and closed to an agent a Manager started, which reaches people through it. */
const OWN_THREADS_LOADED: Served = { ...LOADED, gates: OWN_THREAD_GATES };

/** Behind the workspace's Slack bot, which every Slack tool acts as. */
const SLACK_BOT: Served = { gates: [TOOL_GATE.SLACK] };

/** Every tool served, in the order `tools/list` names them. */
const CATALOG = [
  // The threads, posted to the inbox, where the agent's starter keeps one; a thread is read by its id even where not, since a teammate's agent may still post one.
  served(INBOX_TOOLS.POST, postThreadDoor, {
    ...OWN_THREADS_LOADED,
    variant: (_experiments, open) =>
      open.has(TOOL_GATE.MANAGER)
        ? MANAGER_POST_THREAD_TOOL
        : postThreadToolOf({ slackOn: open.has(TOOL_GATE.SLACK) }),
  }),
  served(
    INBOX_TOOLS.LIST,
    (admitted, input) => runAgentInbox(admitted, { tool: INBOX_TOOL.LIST, input }),
    INBOX_LOADED,
  ),
  served(INBOX_TOOLS.READ, (admitted, input) =>
    runAgentInbox(admitted, { tool: INBOX_TOOL.READ, input }),
  ),
  served(
    INBOX_TOOLS.WITHDRAW,
    (admitted, input) => runAgentInbox(admitted, { tool: INBOX_TOOL.WITHDRAW, input }),
    {
      ...OWN_THREADS_LOADED,
      variant: (_experiments, open) => withdrawToolOf(open.has(TOOL_GATE.MANAGER)),
    },
  ),
  // The pull request, the description, and pages and pictures.
  served(OPEN_PULL_REQUEST_TOOL, (admitted, input) => runAgentOpenPullRequest(admitted, input), {
    gates: [TOOL_GATE.REPOSITORY],
    alwaysLoad: true,
  }),
  served(
    PULL_REQUEST_EVIDENCE_TOOL,
    (admitted, input) => runAgentPostPullRequestEvidence(admitted, input),
    { gates: [TOOL_GATE.REPOSITORY] },
  ),
  served(
    EDIT_DESCRIPTION_TOOL,
    (admitted, input, { sandbox }) => runTurnCappedEditDescription(admitted, input, sandbox),
    { alwaysLoad: true },
  ),
  // Note that a look stands on no gate, because it shows a thread's pictures as much as a description's, and every workspace has threads.
  served(
    LOOK_AT_PICTURE_TOOL,
    (admitted, input, { sandbox }) => runAgentLookAtPicture(admitted, input, sandbox),
    {
      alwaysLoad: true,
      content: lookedPictureContent,
      // Note that a look answers in its own shape, with the gate's words.
      refused: pictureNotLooked,
    },
  ),
  served(
    SHOW_MEDIA_TOOL,
    (admitted, input, { sandbox, standing, callKey }) =>
      runAgentShowMedia(admitted, input, sandbox, { agent: standing.agent, callKey }),
    LOADED,
  ),
  served(
    CODER_SHOW_PAGE_TOOL,
    (admitted, input, { sandbox }) => runAgentShowPage(admitted, input, sandbox),
    { ...LOADED, gates: [TOOL_GATE.TASK] },
  ),
  agentTool(READ_PAGE_TOOL, runReadPage, LOADED),
  // The workspace's agents.
  agentTool(START_AGENT_TOOL, runStartAgent, LOADED),
  agentTool(STOP_AGENT_TOOL, runStopAgent),
  agentTool(LIST_AGENTS_TOOL, runListAgents, LOADED),
  agentTool(CODER_READ_AGENT_TOOL, runReadAgent),
  agentTool(READ_AGENT_CHANGES_TOOL, runReadAgentChanges),
  agentTool(MESSAGE_AGENT_TOOL, runMessageAgent, LOADED),
  agentTool(ADD_SUGGESTION_TOOL, runAddSuggestion, {
    gates: [TOOL_GATE.TASK, TOOL_GATE.REPLY_BUTTONS],
    alwaysLoad: true,
  }),
  agentTool(UPDATE_AGENT_TOOL, runUpdateAgent),
  agentTool(ARCHIVE_AGENT_TOOL, runArchiveAgent),
  agentTool(UNARCHIVE_AGENT_TOOL, runUnarchiveAgent),
  agentTool(LIST_MODELS_TOOL, runListModels),
  served(LIST_MACHINES_TOOL, (admitted, input, { standing }) =>
    Option.isNone(standing.agent)
      ? Effect.succeed(agentToolRejected(CODER_REFUSAL.NO_AGENT))
      : runAgentListMachines(standing.agent.value.userId, admitted.target, input),
  ),
  // Tasks and sections.
  agentTool(LIST_TASKS_TOOL, runListTasks),
  agentTool(READ_TASK_TOOL, runReadTask, LOADED),
  agentTool(CREATE_TASK_TOOL, runCreateTask),
  agentTool(UPDATE_TASK_TOOL, runUpdateTask, LOADED),
  agentTool(CREATE_SECTION_TOOL, runCreateSection),
  agentTool(DELETE_SECTION_TOOL, runDeleteSection),
  // The workspace's members, by the mention link a call names a person by.
  agentTool(LIST_WORKSPACE_MEMBERS_TOOL, runListWorkspaceMembers),
  // Automations.
  agentTool(LIST_AUTOMATIONS_TOOL, runListAutomations),
  agentTool(CREATE_AUTOMATION_TOOL, runCreateAutomation),
  agentTool(UPDATE_AUTOMATION_TOOL, runUpdateAutomation),
  agentTool(DELETE_AUTOMATION_TOOL, runDeleteAutomation),
  agentTool(RUN_AUTOMATION_TOOL, runRunAutomation),
  // The workspace's shared memory.
  agentTool(SAVE_MEMORY_TOOL, runAgentRemember, {
    ...LOADED,
    variant: (_experiments, open) => saveMemoryToolOf(open.has(TOOL_GATE.MANAGER)),
  }),
  agentTool(SEARCH_MEMORY_TOOL, runAgentRecall, LOADED),
  agentTool(LIST_MEMORIES_TOOL, runAgentListMemories),
  agentTool(FORGET_MEMORY_TOOL, runAgentForget),
  // The description's comments.
  commentTool(READ_COMMENTS_TOOL),
  commentTool(REPLY_TO_COMMENT_TOOL),
  commentTool(UPDATE_COMMENT_TOOL),
  // The developer's Mac, offered wherever the agent runs, since a call may go to a machine other than the one a local agent runs on (`machine-routing.ts`).
  served(RUN_ON_MAC_TOOL, (admitted, input) => runOnMacTool(admitted.target, input), {
    refused: machineCommandNotRun,
  }),
  // One app on the developer's Mac, offered wherever the agent runs, since the Mac it reaches is the task's assignee's, where the workspace has Computer use on.
  served(
    COMPUTER_TOOL,
    (admitted, input, { sandbox }) => runComputerTool(admitted.target, input, sandbox),
    {
      gates: [TOOL_GATE.COMPUTER_USE],
      content: computerContent,
      watched: (result) => computerWatched(unparsedWire(result)),
      refused: machineCommandNotRun,
    },
  ),
  // The agent's browser.
  served(BROWSER_TOOL, runAgentBrowser, {
    gates: [TOOL_GATE.TASK, TOOL_GATE.SANDBOX],
    content: browserContent,
    refused: browserNotRun,
  }),
  // The ports of the agent's sandbox, and the one it shares by link.
  portTool(LIST_PORTS_TOOL, runListPorts),
  portTool(SHARE_PORT_TOOL, runSharePort),
  // The workspace's cloud setup, read and saved for the agent's starter on its own repository.
  setupTool(READ_SANDBOX_SETUP_TOOL, runReadSandboxSetup),
  setupTool(EDIT_SANDBOX_SETUP_TOOL, runEditSandboxSetup),
  setupTool(EDIT_RUN_ACTION_TOOL, runEditRunAction),
  // Slack as the bot, where the workspace connected it: where the agent may act, a message, a read, and a reaction.
  agentTool(LIST_SLACK_CHANNELS_TOOL, runListSlackChannels, SLACK_BOT),
  // Note that an agent a Manager started sends none, since it reaches people through that Manager alone.
  agentTool(SEND_SLACK_MESSAGE_TOOL, runSendSlackMessage, {
    gates: [TOOL_GATE.SLACK, TOOL_GATE.UNMANAGED],
  }),
  agentTool(READ_SLACK_TOOL, runReadSlack, SLACK_BOT),
  agentTool(REACT_SLACK_TOOL, runReactSlack, SLACK_BOT),
  // A wakeup booked for later.
  agentTool(SCHEDULE_WAKEUP_TOOL, runScheduleWakeup),
  // A Manager's message to its chat, the one way its words reach people.
  agentTool(SEND_TO_USER_TOOL, runSendToUser, {
    ...LOADED,
    gates: [TOOL_GATE.MANAGER],
    variant: sendToUserToolOf,
  }),
  // A Manager's own chat read, as Slack's tools read a channel: its newest messages, one thread whole, or a search.
  agentTool(READ_CHAT_MESSAGES_TOOL, runReadChatMessages, {
    ...LOADED,
    gates: [TOOL_GATE.MANAGER],
  }),
  agentTool(READ_CHAT_THREAD_TOOL, runReadChatThread, { ...LOADED, gates: [TOOL_GATE.MANAGER] }),
  agentTool(SEARCH_CHAT_TOOL, runSearchChat, { ...LOADED, gates: [TOOL_GATE.MANAGER] }),
  // A Manager's reaction on a message of its chat, as Slack's reactions are added and removed.
  agentTool(REACT_CHAT_TOOL, runReactChat, { ...LOADED, gates: [TOOL_GATE.MANAGER] }),
  // A Manager a Manager makes for the member who asked for one.
  agentTool(CREATE_MANAGER_TOOL, runCreateManager, { gates: [TOOL_GATE.MANAGER] }),
] as const;

/** The name of a tool the catalog serves. */
export type ServedTool = (typeof CATALOG)[number]["name"];

/** The tools served, by name, in the order `tools/list` names them. */
export const TOOL_CATALOG: ReadonlyMap<ServedTool, CatalogTool<ServedTool>> = new Map(
  CATALOG.map((tool) => [tool.name, tool]),
);

const SERVED_NAMES: ReadonlySet<string> = new Set(TOOL_CATALOG.keys());

/** Whether a name a harness called is one of the catalog's tools. */
export function isServedTool(name: string): name is ServedTool {
  return SERVED_NAMES.has(name);
}

/** The first of the tool's gates shut to the agent; none where every one opens, or the tool stands behind none. */
function shutGate(tool: CatalogTool, standing: AgentStanding): ToolGate | undefined {
  return tool.gates?.find((gate) => !standing.open.has(gate));
}

/** Whether the agent is offered the tool: one behind no gate always, and a gated one where each of its gates is open to the agent. */
export function offers(standing: AgentStanding, tool: ServedTool): boolean {
  const served = TOOL_CATALOG.get(tool);

  return served === undefined || shutGate(served, standing) === undefined;
}

/**
 * The words and input schema a tool is listed with to an agent: its
 * variant's, in the words of the agent's workspace's experiments and the
 * gates open to it, where it has one, so an agent is told nothing of an
 * experiment that is off or a tool it is not offered, and a Manager its own
 * rule for threads; its own otherwise.
 */
export function listedTool(
  tool: CatalogTool,
  standing: AgentStanding,
): Pick<CatalogTool, "description" | "inputSchema"> {
  if (tool.variant === undefined) return tool;
  const spec = tool.variant(standing.experiments, standing.open);

  return { description: spec.description, inputSchema: emitJsonSchema(spec.inputSchema) };
}

/**
 * The tools an agent is offered, in the catalog's order. Note that a
 * harness reads the list as its launch begins, so an agent is narrowed
 * launch by launch, and that a tool left off the list may still be called,
 * which `callTool` refuses.
 */
export function offeredTools(standing: AgentStanding): readonly CatalogTool<ServedTool>[] {
  return [...TOOL_CATALOG.values()].filter((tool) => offers(standing, tool.name));
}

/** The prefix of every status a door answers for a call it did not carry out (`not-run`, `not-looked`, `not-saved`, …). */
const NOT_DONE_PREFIX = "not-";

/** The statuses a door answers for a call it refused outright. */
const REFUSED_STATUSES: ReadonlySet<string> = new Set([
  ACTION_RESULT_STATUS.REJECTED,
  ACTION_RESULT_STATUS.UNSUPPORTED,
]);

/** Whether a door's answer is its refusal, which the server answers as a tool error the agent reads. */
export function refusedByDoor(result: WorkspaceMcpToolResult): boolean {
  const { status } = result;

  return (
    status !== undefined && (REFUSED_STATUSES.has(status) || status.startsWith(NOT_DONE_PREFIX))
  );
}

/** One call's answer: the tool's own result, and MCP's tool result of it, what the agent is shown, whether it is the tool's error, and what only the transcript keeps of it. */
export interface ToolCallAnswer {
  readonly result: WorkspaceMcpToolResult;
  readonly content: readonly McpContent[];
  readonly isError: boolean;
  readonly watched?: UnparsedWireValue;
}

/** A call refused at the tool's gate: in the tool's own refusal where it words one, else `rejected` with the gate's words. */
function gateRefusal(tool: CatalogTool, gate: ToolGate): WorkspaceMcpToolResult {
  const { refusal } = GATES[gate];
  const rejected = { status: ACTION_RESULT_STATUS.REJECTED, reason: refusal };

  return tool.refused?.(refusal) ?? rejected;
}

/** A result as the call answers it: as the tool shows it (a picture as an image), else its JSON as one text block, marked an error where it is a refusal. */
function answerOf(tool: CatalogTool, result: WorkspaceMcpToolResult): ToolCallAnswer {
  const watched = tool.watched?.(result);

  return {
    result,
    content: tool.content?.(result) ?? [{ type: "text", text: JSON.stringify(result) }],
    isError: refusedByDoor(result),
    ...(watched === undefined ? undefined : { watched }),
  };
}

/**
 * Runs one call of a served tool as the agent's admitted conversation: the
 * agent's standing read once (`standingOf`), the call refused in its gate's
 * words without its door run where the gate is shut to the agent, and run
 * through its door with the standing otherwise. Note that the gate is read
 * on every call, not only on the list, because a harness may call a tool
 * it was not listed, or a gate may shut mid-run.
 */
export function callTool(
  admitted: AdmittedConversation,
  name: ServedTool,
  input: UnparsedWireValue,
  context: WorkspaceMcpCallContext,
): Effect.Effect<ToolCallAnswer, unknown, WorkspaceMcpToolServices> {
  const tool = TOOL_CATALOG.get(name);

  if (tool === undefined) return Effect.die(new Error(`${name} has no catalog entry`));

  return Effect.flatMap(standingOf(admitted), (standing) => {
    const gate = shutGate(tool, standing);

    if (gate !== undefined) {
      return Effect.succeed(answerOf(tool, gateRefusal(tool, gate)));
    }

    return Effect.map(tool.run(admitted, input, { ...context, standing }), (result) =>
      answerOf(tool, result),
    );
  });
}
