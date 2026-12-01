/**
 * agent-tools.ts -- every tool name an agent's transcript may carry, which the service offers and the desktop draws.
 *
 * The service's tool catalog (`packages/service/src/agents/tool-catalog/catalog.ts`)
 * says which agents each of our tools serves; the names themselves are
 * declared here, once, so the desktop reads a call in a transcript by the
 * same name the service offered it under, the brain's as a coding
 * agent's. Beside them stand the names the retired runtime gave tools of its own that a
 * brain's transcript carries, and the coding agents' web reads that earlier
 * transcripts still name.
 */

import { AGENT_DELEGATE_TOOL, AGENT_MESSAGE_TOOL, AGENT_TODOS_TOOL } from "./agent-wire.js";
import { DESCRIPTION_COMMENT_TOOL } from "./description-comment-wire.js";
import { INBOX_TOOL } from "./inbox-wire.js";
import { SHOW_PAGE_TOOL_NAME } from "./page-wire.js";

/** Every tool we author or declare for a model, by the name the model calls it by. */
export const AGENT_TOOL = {
  // A look at one of the description's pictures, the planning model's and a coding agent's.
  LOOK_AT_PICTURE: "look_at_picture",
  // The tools about the workspace's coding agents, named for any agent offered them.
  LIST_AGENTS: "list_agents",
  READ_AGENT: "read_agent",
  // What one agent of the workspace published: its pull request and the files it changes.
  READ_AGENT_CHANGES: "read_agent_changes",
  // One agent's message to another of its workspace, shown in the two agents' transcripts alone.
  MESSAGE_AGENT: AGENT_MESSAGE_TOOL,
  START_AGENT: "start_agent",
  // A button the agent puts in its reply, which starts a new agent or sends to a running one once a member presses it.
  ADD_SUGGESTION: "add_suggestion",
  STOP_AGENT: "stop_agent",
  UPDATE_AGENT: "update_agent",
  // An agent put away, its turn stopped first, and one brought back.
  ARCHIVE_AGENT: "archive_agent",
  UNARCHIVE_AGENT: "unarchive_agent",
  LIST_TASKS: "list_tasks",
  READ_TASK: "read_task",
  CREATE_TASK: "create_task",
  // The sections the member keeps tasks in in the workspace's sidebar, named for any agent offered `list_tasks`.
  CREATE_SECTION: "create_section",
  DELETE_SECTION: "delete_section",
  // A task of the workspace renamed, given a repository, pinned, or archived, named for any agent offered `list_tasks`.
  UPDATE_TASK: "update_task",
  // The members of the agent's workspace, by the mention link a call names a person by.
  LIST_WORKSPACE_MEMBERS: "list_workspace_members",
  // The workspace's automations, listed, made, changed, and deleted for the member an agent acts for.
  LIST_AUTOMATIONS: "list_automations",
  CREATE_AUTOMATION: "create_automation",
  UPDATE_AUTOMATION: "update_automation",
  DELETE_AUTOMATION: "delete_automation",
  RUN_AUTOMATION: "run_automation",
  // The models an agent may be started on, named for any agent offered `start_agent`.
  LIST_MODELS: "list_models",
  // The machines a start may run an agent on, and those the Mac tools may reach.
  LIST_MACHINES: "list_machines",
  // The workspace's shared memory, which a coding agent keeps and searches.
  SAVE_MEMORY: "save_memory",
  SEARCH_MEMORY: "search_memory",
  // A coding agent's listing of the memories kept since a time, and its forgetting of one a member asked it to.
  LIST_MEMORIES: "list_memories",
  FORGET_MEMORY: "forget_memory",
  // The public reads, every role's: the retired runtime's provider-run search on the agent's own model call, and the page read.
  WEB_SEARCH: "web_search",
  READ_WEB_PAGE: "read_web_page",
  // A command on the developer's own Mac, every role's.
  RUN_ON_MAC: "run_on_mac",
  // A real browser in the agent's own sandbox, which the developer can watch and take over, every role's.
  BROWSER: "browser",
  // The ports a server listens on in a coding agent's own cloud sandbox, and the one it shares by link.
  LIST_PORTS: "list_ports",
  SHARE_PORT: "share_port",
  // The workspace's cloud setup as a cloud agent reads it, and its install script, its repository's setup script, and its run actions as the agent saves them for its starter.
  READ_SANDBOX_SETUP: "read_sandbox_setup",
  EDIT_SANDBOX_SETUP: "edit_sandbox_setup",
  EDIT_RUN_ACTION: "edit_run_action",
  // One app on the developer's own Mac, seen and used in the background, every role's.
  COMPUTER: "computer",
  // The retired runtime's shell and file tools and the code extension's, started in a coding agent's checkout.
  BASH: "bash",
  READ_FILE: "read_file",
  WRITE_FILE: "write_file",
  GLOB: "glob",
  GREP: "grep",
  APPLY_PATCH: "apply_patch",
  // A coding agent's own, and the delegation every agent makes.
  DELEGATE: AGENT_DELEGATE_TOOL,
  EDIT_DESCRIPTION: "edit_description",
  WRITE_TODOS: AGENT_TODOS_TOOL,
  POST_THREAD: INBOX_TOOL.POST,
  WITHDRAW_ASK: INBOX_TOOL.WITHDRAW,
  LIST_THREADS: INBOX_TOOL.LIST,
  READ_THREAD: INBOX_TOOL.READ,
  OPEN_PULL_REQUEST: "open_pull_request",
  // The How I checked this section a coding agent writes into its pull request's description, with the pictures it showed.
  POST_PULL_REQUEST_EVIDENCE: "post_pull_request_evidence",
  // The retired runtime's own, which loaded one of the skills a session was offered.
  LOAD_SKILL: "load_skill",
  // An interactive page shown in the task's side panel, and a read of one by its id.
  SHOW_PAGE: SHOW_PAGE_TOOL_NAME,
  // The description's comment threads, read and answered by the planning model and every coding agent on the task.
  READ_COMMENTS: DESCRIPTION_COMMENT_TOOL.READ,
  REPLY_TO_COMMENT: DESCRIPTION_COMMENT_TOOL.REPLY,
  UPDATE_COMMENT: DESCRIPTION_COMMENT_TOOL.UPDATE,
  READ_PAGE: "read_page",
  // Pictures, recordings, and sound clips from a coding agent's sandbox, shown in its transcript.
  SHOW_MEDIA: "show_media",
  // One message a coding agent sends as the Slack bot in the Slack thread it answers in.
  SEND_SLACK_MESSAGE: "send_slack_message",
  // The Slack channels the bot is in, where a coding agent may post and read as the Slack bot.
  LIST_SLACK_CHANNELS: "list_slack_channels",
  // A Slack channel's latest messages or one thread's, which a coding agent reads as the Slack bot.
  READ_SLACK: "read_slack",
  // A reaction a coding agent adds to a Slack message, or takes off it, as the Slack bot.
  REACT_SLACK: "react_slack",
  // A wakeup a coding agent books for later: its turn ends, and the prompt opens its next turn when due.
  SCHEDULE_WAKEUP: "schedule_wakeup",
  // A Manager's message to its chat, the one way its words reach people.
  SEND_TO_USER: "chat_send",
  // A Manager's own chat read: its newest messages, one thread whole, or the messages a search finds.
  READ_CHAT_MESSAGES: "chat_read_messages",
  READ_CHAT_THREAD: "chat_read_thread",
  SEARCH_CHAT: "chat_search",
  // A Manager's reaction added to a message of its chat, or taken off it.
  REACT_CHAT: "chat_react",
  // A Manager a Manager makes for the member who asked for one, in its own workspace.
  CREATE_MANAGER: "create_manager",
  // The retired runtime's own durable pause, which a coding agent took before it checked on its checks or a deploy again.
  SLEEP: "sleep",
} as const;

export type AgentTool = (typeof AGENT_TOOL)[keyof typeof AGENT_TOOL];

/**
 * The tools the retired runtime gave a brain session of its own, which its
 * transcript carries: its subagent tool for the worker, which earlier transcripts name
 * where the brain now calls its own `delegate`, and the two task
 * controls it added beside any task. Note that their names are its own and
 * the tasks they name are its subagent tasks, not a task of ours.
 */
export const EVE_TOOL = {
  WORKER: "worker",
  TASK_WAIT: "task_wait",
  TASK_CANCEL: "task_cancel",
} as const;

/**
 * The retired runtime's own two tools for a connection, which any agent's transcript may
 * carry: one lists a connection's tools and one runs one. The call it ran
 * is stored beside the run, under its integration's remote name
 * (`integration-wire.ts`'s `INTEGRATION_REMOTE_TOOL`).
 */
export const CONNECTION_TOOL = {
  SEARCH: "connection_search",
  EXECUTE: "connection_execute",
} as const;

/**
 * Tools no agent is offered now whose calls a transcript written then still
 * names: the retired runtime's provider-run web reads, which coding agents ran before they
 * had the public reads, the planning model's four tools about the
 * task's coding agents, since named as `AGENT_TOOL`'s agent tools, the
 * four about the workspace's own issues, gone with them, the inbox's
 * post and read, since named for the threads they post and read, and that
 * read of every thread, since split into a list and a read of one,
 * the four of the workspace's Chat, removed with it, the three that made,
 * changed, and moved threads between channels, removed with them, the brain's lines of
 * code put on the developer's screen and its two whiteboard tools, removed
 * with the Code and Board tabs, a voice call's question queue and
 * hang-up, removed with GPT Live, the memory's two tools, since named for
 * the memory, the plan comments' resolve and reopen, folded into
 * `update_comment`, the plan's edit, renamed for the description it
 * edits, the show of pictures, renamed for the sound clips it shows
 * beside them, a turn's end, removed with Done and follow-ups, and the
 * Inbox's four and a Manager's chat's four, since named for the surface
 * each acts on.
 */
export const RETIRED_TOOL = {
  WEB_FETCH: "web_fetch",
  // Our own search on our key, replaced by the retired runtime's provider-run `web_search` on the agent's own key.
  SEARCH_WEB: "search_web",
  LIST_CODING_AGENTS: "list_coding_agents",
  READ_CODING_AGENT: "read_coding_agent",
  MESSAGE_CODING_AGENT: "message_coding_agent",
  START_CODING_AGENT: "start_coding_agent",
  // Folded into `update_task` (`sectionId`).
  MOVE_TASK: "move_task",
  // Folded into `post_to_inbox` (a post that asks nothing) and `withdraw_ask`.
  CLOSE_INBOX_ITEM: "close_inbox_item",
  REPLY_INBOX: "reply_inbox",
  // Our own issues, removed: a task carries its status and priority now.
  LIST_ISSUES: "list_issues",
  READ_ISSUE: "read_issue",
  CREATE_ISSUE: "create_issue",
  UPDATE_ISSUE: "update_issue",
  // Renamed `post_thread` and `read_threads`, for the threads they post and read.
  POST_TO_INBOX: "post_to_inbox",
  READ_INBOX: "read_inbox",
  // Split into `list_threads` and `read_thread`, as an agent's list and read are.
  READ_THREADS: "read_threads",
  // The workspace's Chat, removed with it.
  POST_CHAT: "post_chat",
  READ_CHAT: "read_chat",
  RESOLVE_ASK: "resolve_ask",
  EDIT_CHANNEL: "edit_channel",
  // The workspace's channels, made, changed, and a thread moved between them, removed with them.
  CREATE_CHANNEL: "create_channel",
  UPDATE_CHANNEL: "update_channel",
  MOVE_THREAD: "move_thread",
  // Code snippets and the task's whiteboard, removed with them.
  SHOW_CODE: "show_code",
  DRAW_ON_BOARD: "draw_on_board",
  LOOK_AT_BOARD: "look_at_board",
  // A voice call's own tools, removed with GPT Live.
  QUEUE_QUESTION: "queue_question",
  WITHDRAW_QUESTION: "withdraw_question",
  END_CALL: "end_call",
  // Renamed `save_memory` and `search_memory`, as every other tool names what it acts on.
  REMEMBER: "remember",
  RECALL: "recall",
  // Folded into `update_comment` (`resolved`), whose name no inbox thread's tool shares.
  RESOLVE_THREAD: "resolve_thread",
  REOPEN_THREAD: "reopen_thread",
  // Renamed `edit_description`, as the task's document is its description.
  EDIT_PLAN: "edit_plan",
  // Renamed `show_media`, as it shows sound clips beside pictures and recordings.
  SHOW_IMAGE: "show_image",
  // Removed with Done and follow-ups: a coding agent's turn ended in a short summary, the reply its developer read.
  END_TURN: "end_turn",
  // Renamed `inbox_*`, for the Inbox they act on (`STORED_TOOL_NAME`).
  POST_THREAD: "post_thread",
  WITHDRAW_ASK: "withdraw_ask",
  LIST_THREADS: "list_threads",
  READ_THREAD: "read_thread",
  // Renamed `chat_*`, for the Manager's chat they act on (`STORED_TOOL_NAME`).
  SEND_TO_USER: "send_to_user",
  READ_CHAT_MESSAGES: "read_chat_messages",
  READ_CHAT_THREAD: "read_chat_thread",
  SEARCH_CHAT: "search_chat",
} as const;

/**
 * The retired tools a call may still name, from an agent whose session
 * listed its tools before they were renamed, each with the tool that took
 * its place, which the service names in its refusal rather than answering
 * an unknown tool.
 */
export const RENAMED_TOOL: ReadonlyMap<string, AgentTool> = new Map([
  [RETIRED_TOOL.EDIT_PLAN, AGENT_TOOL.EDIT_DESCRIPTION],
  [RETIRED_TOOL.SHOW_IMAGE, AGENT_TOOL.SHOW_MEDIA],
  [RETIRED_TOOL.POST_THREAD, AGENT_TOOL.POST_THREAD],
  [RETIRED_TOOL.WITHDRAW_ASK, AGENT_TOOL.WITHDRAW_ASK],
  [RETIRED_TOOL.LIST_THREADS, AGENT_TOOL.LIST_THREADS],
  [RETIRED_TOOL.READ_THREAD, AGENT_TOOL.READ_THREAD],
  [RETIRED_TOOL.SEND_TO_USER, AGENT_TOOL.SEND_TO_USER],
  [RETIRED_TOOL.READ_CHAT_MESSAGES, AGENT_TOOL.READ_CHAT_MESSAGES],
  [RETIRED_TOOL.READ_CHAT_THREAD, AGENT_TOOL.READ_CHAT_THREAD],
  [RETIRED_TOOL.SEARCH_CHAT, AGENT_TOOL.SEARCH_CHAT],
]);

/**
 * The tools a transcript still stores a call of under the name it had
 * before it was named for its surface, by their name now. Note that this
 * holds only until every released desktop and iOS build reads the new
 * names, because a build from before them draws a call by a name it does
 * not know as a bare row, and leaves a Manager's message out of its chat;
 * then the service stores the names the model calls and raises
 * `HOSTED_API_FLOOR` (AGENTS.md's "Breaking the hosted wire"). The chat's
 * three reads are not here, since no released build read them.
 */
const STORED_TOOL_NAME: ReadonlyMap<string, string> = new Map([
  [AGENT_TOOL.POST_THREAD, RETIRED_TOOL.POST_THREAD],
  [AGENT_TOOL.WITHDRAW_ASK, RETIRED_TOOL.WITHDRAW_ASK],
  [AGENT_TOOL.LIST_THREADS, RETIRED_TOOL.LIST_THREADS],
  [AGENT_TOOL.READ_THREAD, RETIRED_TOOL.READ_THREAD],
  [AGENT_TOOL.SEND_TO_USER, RETIRED_TOOL.SEND_TO_USER],
]);

/** The name a transcript stores a call of our tool under: the one it had for a tool `STORED_TOOL_NAME` keeps it for, its own otherwise. */
export function storedToolName(tool: string): string {
  return STORED_TOOL_NAME.get(tool) ?? tool;
}

/**
 * Whether a stored call is one of a Manager's messages to its chat, under
 * either of the names it is stored by: `send_to_user`, as the service
 * stores it (`storedToolName`) and every earlier transcript does, or
 * `chat_send`.
 */
export function isChatSendTool(tool: string): boolean {
  return tool === AGENT_TOOL.SEND_TO_USER || tool === RETIRED_TOOL.SEND_TO_USER;
}

/**
 * Whether a call is one that showed the developer media from a coding
 * agent's sandbox, under either of the names it is stored by: `show_image`,
 * as a transcript written while it was offered by that name stores it, or
 * `show_media`.
 */
export function isShowMediaTool(tool: string): boolean {
  return tool === AGENT_TOOL.SHOW_MEDIA || tool === RETIRED_TOOL.SHOW_IMAGE;
}

/**
 * Claude Code's own tools, by the names its CLI calls them, which a coding
 * agent running on Claude Code calls in place of our shell, file, search,
 * todo, delegation, skill, and web tools, and waits with (background Bash,
 * `Monitor`; an older transcript also names `ScheduleWakeup`, which a
 * launch now denies it for our `schedule_wakeup`). Its to-dos are the CLI's task list, one
 * task created, updated, listed, and read at a time (the four `Task*`
 * tools, which replaced `TodoWrite`'s whole list in CLI 2.1.304; an older
 * transcript still names `TodoWrite`). It stops what it started in the
 * background with `TaskStop`, and sends one of its subagents more with
 * `SendMessage`. Its transcript stores each call under this name; a call to
 * our own MCP server is stored under our tool's name
 * (`claudeCodeWorkspaceTool`).
 */
export const CLAUDE_CODE_TOOL = {
  BASH: "Bash",
  READ: "Read",
  EDIT: "Edit",
  WRITE: "Write",
  NOTEBOOK_EDIT: "NotebookEdit",
  GLOB: "Glob",
  GREP: "Grep",
  WEB_FETCH: "WebFetch",
  WEB_SEARCH: "WebSearch",
  TODO_WRITE: "TodoWrite",
  TASK_CREATE: "TaskCreate",
  TASK_UPDATE: "TaskUpdate",
  TASK_LIST: "TaskList",
  TASK_GET: "TaskGet",
  TASK_STOP: "TaskStop",
  AGENT: "Agent",
  SEND_MESSAGE: "SendMessage",
  SKILL: "Skill",
  MONITOR: "Monitor",
  SCHEDULE_WAKEUP: "ScheduleWakeup",
} as const;

/**
 * Claude Code's own tools no transcript records, by their CLI names:
 * `ToolSearch` loads a deferred tool's schema before its first call, which is
 * the harness reading its own catalog rather than work of the agent's.
 */
export const CLAUDE_CODE_UNRECORDED_TOOL = {
  TOOL_SEARCH: "ToolSearch",
} as const;

/**
 * The name a native harness's call is stored under where it names a tool no
 * transcript registers, such as a retired one a session still calls, the
 * name it called kept in its input (`{ name, input }`), so the call stands in
 * the record, as the error the harness answered it with, rather than being
 * left out.
 */
export const UNKNOWN_TOOL = "unknown_tool";

/**
 * The name our MCP server is registered under, in Claude Code
 * (`mcpServers.team`) and Codex (`mcp_servers.team`) alike. Note that it is
 * not `workspace`, because Claude Code 2.1.322 reserves that name for a
 * server of its own and drops an HTTP server registered under it.
 */
export const WORKSPACE_MCP_SERVER = "team";

/**
 * Every name a stored call may give our MCP server: today's, then
 * `workspace` and `luke`, which it was registered under before, so a
 * transcript stored then still draws its calls as our tools.
 */
export const WORKSPACE_MCP_SERVER_NAMES: ReadonlySet<string> = new Set([
  WORKSPACE_MCP_SERVER,
  "workspace",
  "luke",
]);

/**
 * The key of our MCP server's result `_meta` under which a call's answer
 * carries fields for the people watching the agent alone, which the
 * transcript keeps beside the answer it read (`toolAnswerSettlement`). Note
 * that no harness hands a result's `_meta` to its model: Claude Code passes
 * it to its SDK's consumer as the message's `tool_use_result`, and Codex
 * on its app-server's item, so the model reads the answer as it was without
 * them.
 */
export const WORKSPACE_MCP_WATCHED_META = "vespin.dev/watched";

/** Our tool's own name from a Claude Code call's, `mcp__team__read_thread` being our `read_thread`; none for a tool of any other server. */
export function claudeCodeWorkspaceTool(name: string): string | undefined {
  for (const server of WORKSPACE_MCP_SERVER_NAMES) {
    const prefix = `mcp__${server}__`;

    if (name.startsWith(prefix)) return name.slice(prefix.length);
  }

  return undefined;
}

/**
 * Codex's own work, by the type of the app-server item that does it (its
 * todo list by its own name, since Codex reports it as the turn's plan
 * rather than as an item), which a coding agent running on Codex does in
 * place of our shell, file, search, todo, and delegation tools, and a
 * picture it looked at with `view_image`. Its
 * transcript stores each under this name; a call to our own MCP server is
 * stored under our tool's name (`WORKSPACE_MCP_SERVER_NAMES`), and a call to
 * any other MCP server as `mcpToolCall`.
 */
export const CODEX_TOOL = {
  COMMAND_EXECUTION: "commandExecution",
  FILE_CHANGE: "fileChange",
  MCP_TOOL_CALL: "mcpToolCall",
  WEB_SEARCH: "webSearch",
  TODO_LIST: "todoList",
  SUBAGENT: "collabAgentToolCall",
  IMAGE_VIEW: "imageView",
} as const;

/**
 * Cursor's own tools, by the names its transcript stores their calls under:
 * the SDK's own tool name (`read`, `shell`, `task`) behind `cursor` and
 * capitalized, since its bare names (`grep`, `glob`) are the names of tools
 * of ours a stored call of another kind already holds. A coding agent
 * running on Cursor does its shell, file, search, todo, and delegation work
 * through these. A call to our own MCP server, which Cursor reaches as a
 * custom tool named as Claude Code names it (`mcp__team__read_inbox`), is
 * stored under our tool's name, one to an integration's server as that
 * integration's call, and one to any other MCP server as `cursorMcp`
 * (`cursor-moments.ts`).
 */
export const CURSOR_TOOL = {
  SHELL: "cursorShell",
  READ: "cursorRead",
  WRITE: "cursorWrite",
  EDIT: "cursorEdit",
  DELETE: "cursorDelete",
  LS: "cursorLs",
  GLOB: "cursorGlob",
  GREP: "cursorGrep",
  SEM_SEARCH: "cursorSemSearch",
  READ_LINTS: "cursorReadLints",
  WEB_SEARCH: "cursorWebSearch",
  WEB_FETCH: "cursorWebFetch",
  UPDATE_TODOS: "cursorUpdateTodos",
  CREATE_PLAN: "cursorCreatePlan",
  TASK: "cursorTask",
  MCP: "cursorMcp",
} as const;

/**
 * Gemini's own tools, by the names its transcript stores their calls under:
 * by the kind of work ACP says each call does (`kind`), behind `gemini`,
 * since `agy`'s own names (`read_file`, `write_file`) are the names of
 * tools of ours a stored call of another kind already holds, and ACP
 * promises the kinds where `agy`'s names may change. A shell command, a
 * read, a change to files, a deletion, a move, and the turn's plan each
 * keep the inputs the drawing reads (`native-tool-calls.ts`). Any other
 * call is stored as `geminiTool`, naming `agy`'s own tool. That includes
 * searches, fetches, and a call to an MCP server that is neither ours nor
 * an integration's, where ACP names none of those kinds for it. A call to our own MCP server, which `agy` names
 * `mcp_<server>_<tool>`, is stored under our tool's name, and one to an
 * integration's server as that integration's call (`gemini-moments.ts`).
 */
export const GEMINI_TOOL = {
  COMMAND: "geminiCommand",
  READ: "geminiRead",
  EDIT: "geminiEdit",
  DELETE: "geminiDelete",
  MOVE: "geminiMove",
  PLAN: "geminiPlan",
  TOOL: "geminiTool",
} as const;
