import type {
  BackgroundTaskSummary,
  PermissionUpdate,
  SessionCronSummary,
} from "@anthropic-ai/claude-agent-sdk";

type Recorded =
  | string
  | number
  | boolean
  | null
  | readonly Recorded[]
  | { readonly [key: string]: Recorded };

const SESSION = "00000000-0000-4000-8000-000000000001";

const STOPPED_COMMAND = "sleep 600";

let uuid = 0;

function nextUuid(): string {
  uuid += 1;

  return `00000000-0000-4000-8000-${String(uuid).padStart(12, "0")}`;
}

const INIT: Recorded = {
  type: "system",
  subtype: "init",
  session_id: SESSION,
  apiKeySource: "none",
  claude_code_version: "2.1.304",
  cwd: "/workspace/repository",
  tools: ["Bash", "Edit", "Write", "ScheduleWakeup", "mcp__team__read_inbox"],
  mcp_servers: [{ name: "team", status: "connected" }],
  model: "claude-sonnet",
  permissionMode: "bypassPermissions",
  uuid: nextUuid(),
};

function toolUse(name: string, input: Recorded): Recorded {
  return {
    type: "assistant",
    message: { content: [{ type: "tool_use", id: `toolu_${name}`, name, input }] },
    parent_tool_use_id: null,
    session_id: SESSION,
    uuid: nextUuid(),
  };
}

function toolResult(id: string, text: string): Recorded {
  return {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }],
    },
    parent_tool_use_id: null,
    session_id: SESSION,
    uuid: nextUuid(),
  };
}

function said(text: string): Recorded {
  return {
    type: "assistant",
    message: { content: [{ type: "text", text }] },
    parent_tool_use_id: null,
    session_id: SESSION,
    uuid: nextUuid(),
  };
}

function result(subtype: string, said: { readonly local_command?: string } = {}) {
  return {
    type: "result",
    subtype,
    is_error: subtype !== "success",
    session_id: SESSION,
    uuid: nextUuid(),
    ...said,
  } satisfies Recorded;
}

export interface StopReport {
  readonly background_tasks: BackgroundTaskSummary[];
  readonly session_crons: SessionCronSummary[];
}

export const NOTHING_IN_FLIGHT: StopReport = { background_tasks: [], session_crons: [] };

export interface PermissionAsk {
  readonly toolName: string;
  readonly input: Record<string, string>;
  readonly toolUseID: string;
  readonly requestId: string;
  readonly title?: string;
  readonly description?: string;
  readonly suggestions?: PermissionUpdate[];
}

export type Step =
  | { readonly emit: Recorded }
  | { readonly stopHook: StopReport }
  | { readonly askPermission: PermissionAsk }
  | { readonly awaitPrompt: true }
  | { readonly untilInterrupted: true };

export const STOPPED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: toolUse("Bash", { command: STOPPED_COMMAND }) },
  { untilInterrupted: true },
  { emit: result("error_during_execution") },
];

export const SHORT_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: said("Done.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

function streamEvent(event: Recorded): Recorded {
  return {
    type: "stream_event",
    event,
    parent_tool_use_id: null,
    session_id: SESSION,
    uuid: nextUuid(),
  };
}

const STREAMED_INPUT_TOKENS = {
  input_tokens: 40,
  cache_read_input_tokens: 151_000,
  cache_creation_input_tokens: 960,
};

export const STREAMED_TURN: readonly Step[] = [
  { emit: INIT },
  {
    emit: streamEvent({
      type: "message_start",
      message: { id: "msg_streamed", role: "assistant", content: [], usage: STREAMED_INPUT_TOKENS },
    }),
  },
  {
    emit: streamEvent({
      type: "content_block_start",
      index: 0,
      content_block: { type: "thinking", thinking: "", signature: "" },
    }),
  },
  { emit: said("Done.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

export const ASKED_COMMAND = `cat > notes.md <<'EOF'\n${"A line the agent wrote.\n".repeat(400)}EOF`;

export const BASH_ASK: PermissionAsk = {
  toolName: "Bash",
  input: { command: ASKED_COMMAND, description: "Write the notes" },
  toolUseID: "toolu_Bash",
  requestId: "can-use-tool-1",
  title: "Claude wants to run cat > notes.md",
  suggestions: [
    {
      type: "addRules",
      rules: [{ toolName: "Bash", ruleContent: "cat:*" }],
      behavior: "allow",
      destination: "localSettings",
    },
  ],
};

export const ASKED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: toolUse("Bash", BASH_ASK.input) },
  { askPermission: BASH_ASK },
  { emit: toolResult("toolu_Bash", "") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

export const ASKED_STOPPED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: toolUse("Bash", BASH_ASK.input) },
  { askPermission: BASH_ASK },
  { emit: result("error_during_execution") },
];
