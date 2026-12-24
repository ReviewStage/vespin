import {
  CLAUDE_CODE_TOOL,
  CLAUDE_CODE_UNRECORDED_TOOL,
  MCP_SERVER,
  mcpToolPrefix,
} from "@repo/agent-runner/protocol";
import { AGENT_DELEGATE_TOOL, AGENT_MESSAGE_TOOL, AGENT_TODOS_TOOL } from "./agent-wire.js";
import { DESCRIPTION_COMMENT_TOOL } from "./description-comment-wire.js";
import { INBOX_TOOL } from "./inbox-wire.js";
import { SHOW_PAGE_TOOL_NAME } from "./page-wire.js";

export const AGENT_TOOL = {
  LOOK_AT_PICTURE: "look_at_picture",
  LIST_AGENTS: "list_agents",
  READ_AGENT: "read_agent",
  READ_AGENT_CHANGES: "read_agent_changes",
  MESSAGE_AGENT: AGENT_MESSAGE_TOOL,
  START_AGENT: "start_agent",
  STOP_AGENT: "stop_agent",
  UPDATE_AGENT: "update_agent",
  ARCHIVE_AGENT: "archive_agent",
  UNARCHIVE_AGENT: "unarchive_agent",
  LIST_TASKS: "list_tasks",
  READ_TASK: "read_task",
  CREATE_TASK: "create_task",
  CREATE_SECTION: "create_section",
  DELETE_SECTION: "delete_section",
  UPDATE_TASK: "update_task",
  LIST_WORKSPACE_MEMBERS: "list_workspace_members",
  LIST_AUTOMATIONS: "list_automations",
  SAVE_AUTOMATION: "save_automation",
  DELETE_AUTOMATION: "delete_automation",
  RUN_AUTOMATION: "run_automation",
  LIST_MODELS: "list_models",
  LIST_MACHINES: "list_machines",
  SAVE_MEMORY: "save_memory",
  SEARCH_MEMORY: "search_memory",
  LIST_MEMORIES: "list_memories",
  FORGET_MEMORY: "forget_memory",
  WEB_SEARCH: "web_search",
  READ_WEB_PAGE: "read_web_page",
  RUN_ON_MAC: "run_on_mac",
  BROWSER: "browser",
  LIST_PORTS: "list_ports",
  SHARE_PORT: "share_port",
  READ_SANDBOX_SETUP: "read_sandbox_setup",
  EDIT_SANDBOX_SETUP: "edit_sandbox_setup",
  EDIT_RUN_ACTION: "edit_run_action",
  COMPUTER: "computer",
  BASH: "bash",
  READ_FILE: "read_file",
  WRITE_FILE: "write_file",
  GLOB: "glob",
  GREP: "grep",
  APPLY_PATCH: "apply_patch",
  DELEGATE: AGENT_DELEGATE_TOOL,
  EDIT_DESCRIPTION: "edit_description",
  WRITE_TODOS: AGENT_TODOS_TOOL,
  POST_THREAD: INBOX_TOOL.POST,
  WITHDRAW_ASK: INBOX_TOOL.WITHDRAW,
  LIST_THREADS: INBOX_TOOL.LIST,
  READ_THREAD: INBOX_TOOL.READ,
  OPEN_PULL_REQUEST: "open_pull_request",
  POST_PULL_REQUEST_EVIDENCE: "post_pull_request_evidence",
  LOAD_SKILL: "load_skill",
  SHOW_PAGE: SHOW_PAGE_TOOL_NAME,
  READ_COMMENTS: DESCRIPTION_COMMENT_TOOL.READ,
  REPLY_TO_COMMENT: DESCRIPTION_COMMENT_TOOL.REPLY,
  UPDATE_COMMENT: DESCRIPTION_COMMENT_TOOL.UPDATE,
  READ_PAGE: "read_page",
  SHOW_MEDIA: "show_media",
  SEND_SLACK_MESSAGE: "send_slack_message",
  LIST_SLACK_CHANNELS: "list_slack_channels",
  READ_SLACK: "read_slack",
  REACT_SLACK: "react_slack",
  DRAFT_MCP_SERVER: "draft_mcp_server",
  SEND_FEEDBACK: "send_feedback",
  SCHEDULE_WAKEUP: "schedule_wakeup",
  SEND_TO_USER: "chat_send",
  READ_CHAT_MESSAGES: "chat_read_messages",
  READ_CHAT_THREAD: "chat_read_thread",
  SEARCH_CHAT: "chat_search",
  REACT_CHAT: "chat_react",
  REACT_TO_AGENT: "react_to_agent",
  EDIT_CHAT: "chat_edit",
  CREATE_MANAGER: "create_manager",
  LIST_OPEN_ASKS: "list_open_asks",
  SETTINGS: "settings",
  SKILLS: "skills",
  WORKSPACE_SETUP: "workspace_setup",
  SLEEP: "sleep",
} as const;

export type AgentTool = (typeof AGENT_TOOL)[keyof typeof AGENT_TOOL];

export const EVE_TOOL = {
  WORKER: "worker",
  TASK_WAIT: "task_wait",
  TASK_CANCEL: "task_cancel",
} as const;

export const CONNECTION_TOOL = {
  SEARCH: "connection_search",
  EXECUTE: "connection_execute",
} as const;

export const TOOL_GATEWAY = {
  SERVER: "connections",
  SEARCH: "search_tools",
  CALL: "call_tool",
} as const;

export const RETIRED_TOOL = {
  WEB_FETCH: "web_fetch",
  SEARCH_WEB: "search_web",
  LIST_CODING_AGENTS: "list_coding_agents",
  READ_CODING_AGENT: "read_coding_agent",
  MESSAGE_CODING_AGENT: "message_coding_agent",
  START_CODING_AGENT: "start_coding_agent",
  MOVE_TASK: "move_task",
  CLOSE_INBOX_ITEM: "close_inbox_item",
  REPLY_INBOX: "reply_inbox",
  LIST_ISSUES: "list_issues",
  READ_ISSUE: "read_issue",
  CREATE_ISSUE: "create_issue",
  UPDATE_ISSUE: "update_issue",
  POST_TO_INBOX: "post_to_inbox",
  READ_INBOX: "read_inbox",
  READ_THREADS: "read_threads",
  POST_CHAT: "post_chat",
  READ_CHAT: "read_chat",
  RESOLVE_ASK: "resolve_ask",
  EDIT_CHANNEL: "edit_channel",
  CREATE_CHANNEL: "create_channel",
  UPDATE_CHANNEL: "update_channel",
  MOVE_THREAD: "move_thread",
  SHOW_CODE: "show_code",
  DRAW_ON_BOARD: "draw_on_board",
  LOOK_AT_BOARD: "look_at_board",
  QUEUE_QUESTION: "queue_question",
  WITHDRAW_QUESTION: "withdraw_question",
  END_CALL: "end_call",
  REMEMBER: "remember",
  RECALL: "recall",
  RESOLVE_THREAD: "resolve_thread",
  REOPEN_THREAD: "reopen_thread",
  EDIT_PLAN: "edit_plan",
  SHOW_IMAGE: "show_image",
  END_TURN: "end_turn",
  POST_THREAD: "post_thread",
  WITHDRAW_ASK: "withdraw_ask",
  LIST_THREADS: "list_threads",
  READ_THREAD: "read_thread",
  SEND_TO_USER: "send_to_user",
  READ_CHAT_MESSAGES: "read_chat_messages",
  READ_CHAT_THREAD: "read_chat_thread",
  SEARCH_CHAT: "search_chat",
  ADD_SUGGESTION: "add_suggestion",
  CREATE_AUTOMATION: "create_automation",
  UPDATE_AUTOMATION: "update_automation",
  RANK_INBOX: "rank_inbox",
} as const;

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

export const ALIASED_TOOL: ReadonlyMap<string, AgentTool> = new Map([
  [RETIRED_TOOL.CREATE_AUTOMATION, AGENT_TOOL.SAVE_AUTOMATION],
  [RETIRED_TOOL.UPDATE_AUTOMATION, AGENT_TOOL.SAVE_AUTOMATION],
]);

export function isChatSendTool(tool: string): boolean {
  return tool === AGENT_TOOL.SEND_TO_USER || tool === RETIRED_TOOL.SEND_TO_USER;
}

export function isShowMediaTool(tool: string): boolean {
  return tool === AGENT_TOOL.SHOW_MEDIA || tool === RETIRED_TOOL.SHOW_IMAGE;
}

export { CLAUDE_CODE_TOOL, CLAUDE_CODE_UNRECORDED_TOOL };

export const UNKNOWN_TOOL = "unknown_tool";

export const WORKSPACE_MCP_SERVER_NAMES: ReadonlySet<string> = new Set([
  MCP_SERVER,
  "workspace",
  "luke",
]);

export const WORKSPACE_MCP_WATCHED_META = "vespin.dev/watched";

export function claudeCodeWorkspaceTool(name: string): string | undefined {
  for (const server of WORKSPACE_MCP_SERVER_NAMES) {
    const prefix = mcpToolPrefix(server);

    if (name.startsWith(prefix)) return name.slice(prefix.length);
  }

  return undefined;
}

export const CODEX_TOOL = {
  COMMAND_EXECUTION: "commandExecution",
  FILE_CHANGE: "fileChange",
  MCP_TOOL_CALL: "mcpToolCall",
  WEB_SEARCH: "webSearch",
  TODO_LIST: "todoList",
  SUBAGENT: "collabAgentToolCall",
  IMAGE_VIEW: "imageView",
  SLEEP: "clockSleep",
} as const;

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

export const GEMINI_TOOL = {
  COMMAND: "geminiCommand",
  READ: "geminiRead",
  EDIT: "geminiEdit",
  DELETE: "geminiDelete",
  MOVE: "geminiMove",
  PLAN: "geminiPlan",
  TOOL: "geminiTool",
} as const;

const GEMINI_WEB_TOOL = {
  SEARCH: "search_web",
  READ_URL: "read_url_content",
  BROWSER: "browser_subagent",
} as const;

const GEMINI_WEB_TOOLS: ReadonlySet<string> = new Set(Object.values(GEMINI_WEB_TOOL));

export function isGeminiWebTool(name: string): boolean {
  return GEMINI_WEB_TOOLS.has(name);
}
