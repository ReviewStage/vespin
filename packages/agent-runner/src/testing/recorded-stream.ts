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
const NONCE = "a1b2c3d4e5f6";

export const TURN_DONE = { FIRST: "AGENT-PROBE-TURN-1-DONE" } as const;

export const STOPPED_COMMAND = "sleep 600";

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

function partial(text: string): Recorded {
  return {
    type: "stream_event",
    event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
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

export const STRAY_RESULT = result("success");

export interface StopReport {
  readonly background_tasks: BackgroundTaskSummary[];
  readonly session_crons: SessionCronSummary[];
}

const NOTHING_IN_FLIGHT: StopReport = { background_tasks: [], session_crons: [] };

const BACKGROUND_SLEEP: BackgroundTaskSummary = {
  id: "bash_1",
  type: "shell",
  status: "running",
  description: "sleep 45",
  command: `sleep 45 && echo agent-probe-background-${NONCE}`,
};

export const WAKEUP: SessionCronSummary = {
  id: "cron_1",
  schedule: "17 12 21 10 *",
  recurring: false,
  prompt: "Continue Vespin's probe from step 4.",
};

export interface PermissionAsk {
  readonly toolName: string;
  readonly input: Record<string, string>;
  readonly toolUseID: string;
  readonly requestId: string;
  readonly title?: string;
  readonly suggestions?: PermissionUpdate[];
}

export type Step =
  | { readonly emit: Recorded; readonly namesNoPrompt?: true }
  | { readonly stopHook: StopReport }
  | { readonly askPermission: PermissionAsk }
  | { readonly awaitPrompt: true }
  | { readonly untilInterrupted: true }
  | { readonly untilReleased: true };

export const WORKFLOW_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: toolUse("Write", { file_path: `agent-probe/${NONCE}.txt`, content: NONCE }) },
  { emit: toolResult("toolu_Write", "File created") },
  { emit: toolUse("Bash", { command: "bash /opt/agent-probe/leak-check.sh" }) },
  { emit: toolResult("toolu_Bash", 'APP_PROBE_LEAK_CHECK {"user":"agent","sudo":false}\n') },
  {
    emit: toolUse("Bash", {
      command: `sleep 45 && echo agent-probe-background-${NONCE}`,
      run_in_background: true,
    }),
  },
  {
    emit: toolUse("ScheduleWakeup", {
      delaySeconds: 60,
      reason: "wait",
      prompt: "Continue Vespin's probe from step 4.",
      noop: false,
    }),
  },
  { stopHook: { background_tasks: [BACKGROUND_SLEEP], session_crons: [WAKEUP] } },
  { emit: result("success") },
  { emit: partial("AGENT-PROBE-") },
  { emit: partial("TURN-1-DONE") },
  { emit: said(TURN_DONE.FIRST) },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

export const STOPPED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: toolUse("Bash", { command: STOPPED_COMMAND }) },
  { untilInterrupted: true },
  { emit: result("error_during_execution") },
];

export const GOAL_CLEARED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: said("Working toward the goal.") },
  { untilInterrupted: true },
  { emit: result("error_during_execution") },
  { awaitPrompt: true },
  { emit: result("success") },
];

export const FOLLOW_UP_TURNS: readonly Step[] = [
  { emit: INIT },
  { emit: said("Working on the first message.") },
  { untilReleased: true },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
  { awaitPrompt: true },
  { emit: said("Done with the second.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

export const WAKEUP_STOPPED_TURN: readonly Step[] = [
  { emit: INIT },
  {
    emit: toolUse("ScheduleWakeup", {
      delaySeconds: 60,
      reason: "wait",
      prompt: "go",
      noop: false,
    }),
  },
  { stopHook: { background_tasks: [], session_crons: [WAKEUP] } },
  { emit: result("success") },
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

export const GOAL_REFUSED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: said("/goal is unavailable.") },
  { emit: result("success", { local_command: "goal" }) },
];

function unrecoverableWarning() {
  return {
    type: "system",
    subtype: "informational",
    content:
      "Goal cleared after an unrecoverable error: credit balance is too low. Run /goal again to continue",
    level: "warning",
    session_id: SESSION,
    uuid: nextUuid(),
  } satisfies Recorded;
}

export const GOAL_UNRECOVERABLE_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: unrecoverableWarning() },
  { emit: result("error_during_execution") },
];

export const GOAL_REPLACED_PAST_UNRECOVERABLE: readonly Step[] = [
  { emit: INIT },
  { emit: said("Working toward the goal.") },
  { untilInterrupted: true },
  { awaitPrompt: true },
  { emit: unrecoverableWarning() },
  { emit: result("error_during_execution"), namesNoPrompt: true },
  { emit: said("Working toward the new goal.") },
  { emit: result("success") },
];

export const STRAY_RESULT_THEN_GOAL_REFUSED: readonly Step[] = [
  { emit: INIT },
  { emit: STRAY_RESULT, namesNoPrompt: true },
  { emit: said("/goal is unavailable.") },
  { emit: result("success", { local_command: "goal" }) },
];

export const STRAY_RESULT_THEN_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: STRAY_RESULT, namesNoPrompt: true },
  { emit: said("Done.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

export const STRAY_RESULT_THEN_SILENCE: readonly Step[] = [
  { emit: INIT },
  { emit: STRAY_RESULT, namesNoPrompt: true },
  { untilReleased: true },
];

export const WARM_TURNS: readonly Step[] = [
  ...SHORT_TURN,
  { awaitPrompt: true },
  { emit: said("Done with the second.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

const CONNECTION_LOST_RESULT = {
  ...result("success"),
  is_error: true,
  result: "API Error: Connection error.",
} as const;

const CREDENTIAL_REFUSED_RESULT = {
  ...result("success"),
  is_error: true,
  result: "API Error: 401 Invalid API key · Please run /login",
  api_error_status: 401,
} as const;

export const CONNECTION_LOST_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: said("Working on it.") },
  { emit: CONNECTION_LOST_RESULT },
  { awaitPrompt: true },
  { emit: said("Done.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];

export const CONNECTION_LOST_TWICE: readonly Step[] = [
  { emit: INIT },
  { emit: said("Working on it.") },
  { emit: CONNECTION_LOST_RESULT },
  { awaitPrompt: true },
  { emit: CONNECTION_LOST_RESULT },
];

export const CREDENTIAL_REFUSED_TURN: readonly Step[] = [
  { emit: INIT },
  { emit: CREDENTIAL_REFUSED_RESULT },
];

export const WAKEUP_WAIT: readonly Step[] = [
  { emit: INIT },
  {
    emit: toolUse("ScheduleWakeup", {
      delaySeconds: 600,
      reason: "wait",
      prompt: "go",
      noop: false,
    }),
  },
  { stopHook: { background_tasks: [], session_crons: [WAKEUP] } },
  { emit: result("success") },
  { untilReleased: true },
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

export const ASKED_THEN_MESSAGE: readonly Step[] = [
  { emit: INIT },
  { emit: toolUse("Bash", BASH_ASK.input) },
  { askPermission: BASH_ASK },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
  { awaitPrompt: true },
  { emit: said("Done with the second.") },
  { stopHook: NOTHING_IN_FLIGHT },
  { emit: result("success") },
];
