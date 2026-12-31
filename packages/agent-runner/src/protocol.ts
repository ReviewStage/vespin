import type {
  BackgroundTaskSummary,
  SDKMessage,
  SessionCronSummary,
} from "@anthropic-ai/claude-agent-sdk";
import type { SDKMessage as CursorSdkMessage, ModelCallCompletedUpdate } from "@cursor/sdk";
import {
  type Harness,
  RUNNER_HARNESS,
  UUID_PATTERN,
  type WireValue,
  wireUuidSchema,
} from "@repo/wire";
import type { GoalNotice } from "@repo/wire/ui-messages";
import { Option, Predicate, Schema } from "effect";
import type { CodexErrorInfo, ServerNotification } from "./codex-protocol/index.js";

export { type Harness, RUNNER_HARNESS };

export const RUNNER_ENV = {
  BEARER: "APP_RUNNER_TOKEN",
  CLAUDE_TOKEN: "CLAUDE_CODE_OAUTH_TOKEN",
  API_KEY: "ANTHROPIC_API_KEY",
  OPENAI_API_KEY: "OPENAI_API_KEY",
  CURSOR_API_KEY: "CURSOR_API_KEY",
  GEMINI_API_KEY: "GEMINI_API_KEY",
  AGY_TOKEN: "APP_RUNNER_AGY_TOKEN",
  AGY_AUTH_STATE: "APP_RUNNER_AGY_AUTH_STATE",
  PLACE: "APP_RUNNER_PLACE",
  LINES_URL: "APP_RUNNER_LINES_URL",
  GATEWAY: "APP_RUNNER_GATEWAY",
  GIT_CREDENTIAL_URL: "VESPIN_GIT_CREDENTIAL_URL",
  GIT_CREDENTIAL_TOKEN: "VESPIN_GIT_CREDENTIAL_TOKEN",
  SECRET_NAMES: "APP_RUNNER_SECRET_NAMES",
  CREDENTIAL_HOME: "APP_RUNNER_CREDENTIAL_HOME",
} as const;

export const SECRET_NAMES_SEPARATOR = ",";

export const RUNNER_GATEWAY = {
  HANDED: "handed",
} as const;

export const PROVIDER_CREDENTIALS = [
  RUNNER_ENV.CLAUDE_TOKEN,
  RUNNER_ENV.API_KEY,
  RUNNER_ENV.OPENAI_API_KEY,
  RUNNER_ENV.CURSOR_API_KEY,
  RUNNER_ENV.GEMINI_API_KEY,
] as const;

export type ProviderCredential = (typeof PROVIDER_CREDENTIALS)[number];

export const GATEWAY_ENV = {
  ANTHROPIC_BASE_URL: "ANTHROPIC_BASE_URL",
  ANTHROPIC_AUTH_TOKEN: "ANTHROPIC_AUTH_TOKEN",
  ANTHROPIC_CUSTOM_HEADERS: "ANTHROPIC_CUSTOM_HEADERS",
  OPENAI_BASE_URL: "OPENAI_BASE_URL",
} as const;

export const GATEWAY_CREDENTIALS: readonly string[] = [
  GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN,
  GATEWAY_ENV.ANTHROPIC_CUSTOM_HEADERS,
];

export const RUNNER_PLACE = {
  HOST: "host",
} as const;

export const INSTALLED_SKILLS = {
  SKILLS: "skills",
  MANIFEST: ".claude-plugin/plugin.json",
  PLUGIN: "workspace",
} as const;

export { MCP_SERVER } from "@repo/wire";

const MCP_TOOL_NAME = { LEAD: "mcp__", SEPARATOR: "__" } as const;

export function mcpServerRule(server: string): string {
  return `${MCP_TOOL_NAME.LEAD}${server}`;
}

export function mcpToolPrefix(server: string): string {
  return `${mcpServerRule(server)}${MCP_TOOL_NAME.SEPARATOR}`;
}

export function mcpToolName(server: string, tool: string): string {
  return `${mcpToolPrefix(server)}${tool}`;
}

export function parseMcpToolName(
  name: string,
): { readonly server: string; readonly tool: string } | undefined {
  const { LEAD, SEPARATOR } = MCP_TOOL_NAME;

  if (!name.startsWith(LEAD)) return undefined;
  const rest = name.slice(LEAD.length);
  const at = rest.indexOf(SEPARATOR, 1);
  const tool = at === -1 ? "" : rest.slice(at + SEPARATOR.length);

  return tool === "" ? undefined : { server: rest.slice(0, at), tool };
}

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

export const CLAUDE_CODE_UNRECORDED_TOOL = {
  TOOL_SEARCH: "ToolSearch",
} as const;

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

export const GEMINI_OFFLOADED_NOTES = /(?:\n\[Resource offloaded to file:\/\/[^\n]*\])+$/;

export const GEMINI_TOOL = {
  COMMAND: "geminiCommand",
  READ: "geminiRead",
  EDIT: "geminiEdit",
  DELETE: "geminiDelete",
  MOVE: "geminiMove",
  PLAN: "geminiPlan",
  TOOL: "geminiTool",
} as const;

export const CURSOR_TASK_ANSWER_KEYS = [
  "agentId",
  "isBackground",
  "durationMs",
  "resultSuffix",
  "backgroundReason",
] as const;

export const CURSOR_TOOL_OF: ReadonlyMap<string, string> = new Map([
  ["shell", CURSOR_TOOL.SHELL],
  ["read", CURSOR_TOOL.READ],
  ["write", CURSOR_TOOL.WRITE],
  ["edit", CURSOR_TOOL.EDIT],
  ["delete", CURSOR_TOOL.DELETE],
  ["ls", CURSOR_TOOL.LS],
  ["glob", CURSOR_TOOL.GLOB],
  ["grep", CURSOR_TOOL.GREP],
  ["semSearch", CURSOR_TOOL.SEM_SEARCH],
  ["readLints", CURSOR_TOOL.READ_LINTS],
  ["webSearch", CURSOR_TOOL.WEB_SEARCH],
  ["webFetch", CURSOR_TOOL.WEB_FETCH],
  ["updateTodos", CURSOR_TOOL.UPDATE_TODOS],
  ["createPlan", CURSOR_TOOL.CREATE_PLAN],
  ["task", CURSOR_TOOL.TASK],
]);

const CLAUDE_CODE_DENIED_TOOL = {
  LIST_AGENTS: "ListAgents",
  CRON_CREATE: "CronCreate",
  CRON_DELETE: "CronDelete",
  CRON_LIST: "CronList",
  REMOTE_TRIGGER: "RemoteTrigger",
  PUSH_NOTIFICATION: "PushNotification",
  ASK_USER_QUESTION: "AskUserQuestion",
  REPORT_FINDINGS: "ReportFindings",
  WORKFLOW: "Workflow",
} as const;

export const CLAUDE_CODE_TOOLS = {
  ADDED: [
    CLAUDE_CODE_TOOL.GLOB,
    CLAUDE_CODE_TOOL.GREP,
    CLAUDE_CODE_TOOL.TASK_CREATE,
    CLAUDE_CODE_TOOL.TASK_UPDATE,
    CLAUDE_CODE_TOOL.TASK_LIST,
    CLAUDE_CODE_TOOL.TASK_GET,
  ],
  DENIED: [
    CLAUDE_CODE_DENIED_TOOL.LIST_AGENTS,
    CLAUDE_CODE_DENIED_TOOL.CRON_CREATE,
    CLAUDE_CODE_DENIED_TOOL.CRON_DELETE,
    CLAUDE_CODE_DENIED_TOOL.CRON_LIST,
    CLAUDE_CODE_DENIED_TOOL.REMOTE_TRIGGER,
    CLAUDE_CODE_DENIED_TOOL.PUSH_NOTIFICATION,
    CLAUDE_CODE_DENIED_TOOL.ASK_USER_QUESTION,
    CLAUDE_CODE_DENIED_TOOL.REPORT_FINDINGS,
    CLAUDE_CODE_TOOL.SCHEDULE_WAKEUP,
  ],
  MANAGER_DENIED: [CLAUDE_CODE_DENIED_TOOL.WORKFLOW],
} as const;

export const CLAUDE_CODE_SKILL_OVERRIDES = {
  ALL: {
    loop: "off",
    schedule: "off",
    "update-config": "user-invocable-only",
    "keybindings-help": "user-invocable-only",
    "fewer-permission-prompts": "user-invocable-only",
    "plugin-authoring": "user-invocable-only",
  },
  MANAGER: { "workflow-authoring": "off" },
} as const;

export const PERMISSION_MODE = {
  FULL_ACCESS: "full_access",
  ASK: "ask",
  AUTO: "auto",
} as const;

export type PermissionMode = (typeof PERMISSION_MODE)[keyof typeof PERMISSION_MODE];

const PermissionModeSchema = Schema.Literals(Object.values(PERMISSION_MODE));

export const CLAUDE_CODE_UNASKED_TOOLS = [
  CLAUDE_CODE_TOOL.READ,
  CLAUDE_CODE_TOOL.GLOB,
  CLAUDE_CODE_TOOL.GREP,
  CLAUDE_CODE_TOOL.WEB_FETCH,
  CLAUDE_CODE_TOOL.WEB_SEARCH,
  CLAUDE_CODE_TOOL.SKILL,
  CLAUDE_CODE_UNRECORDED_TOOL.TOOL_SEARCH,
  CLAUDE_CODE_TOOL.TASK_CREATE,
  CLAUDE_CODE_TOOL.TASK_UPDATE,
  CLAUDE_CODE_TOOL.TASK_LIST,
  CLAUDE_CODE_TOOL.TASK_GET,
] as const;

const AllowedCommandsSchema = Schema.Array(Schema.Array(Schema.String));

export const LAUNCH_PATH = {
  SOURCE_SNAPSHOT: "source_snapshot",
  WORKSPACE_DRIVE: "workspace_drive",
  IMAGE: "image",
  RESUMED: "resumed",
  RELAUNCHED: "relaunched",
  FRESH: "fresh",
  WARM: "warm",
} as const;

export type LaunchPath = (typeof LAUNCH_PATH)[keyof typeof LAUNCH_PATH];

export const EFFORT = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  XHIGH: "xhigh",
  MAX: "max",
} as const;

export type Effort = (typeof EFFORT)[keyof typeof EFFORT];

const EffortSchema = Schema.Literals(Object.values(EFFORT));

export const CODEX_EFFORT = {
  NONE: "none",
  MINIMAL: "minimal",
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  XHIGH: "xhigh",
  MAX: "max",
  PERSISTENT: "persistent",
} as const;

export type CodexEffort = (typeof CODEX_EFFORT)[keyof typeof CODEX_EFFORT];

const CodexEffortSchema = Schema.Literals(Object.values(CODEX_EFFORT));

export const INPUT_LINE = {
  MESSAGE: "message",
  STOP: "stop",
  MODEL: "model",
  RETIRE: "retire",
  WARM: "warm",
  APPROVAL: "approval",
} as const;

export const APPROVAL_DECISION = {
  ALLOW: "allow",
  ALLOW_FOR_AGENT: "allow_for_agent",
  DENY: "deny",
} as const;

export type ApprovalDecision = (typeof APPROVAL_DECISION)[keyof typeof APPROVAL_DECISION];

const ApprovalDecisionSchema = Schema.Literals(Object.values(APPROVAL_DECISION));

export const APPROVAL_BY = {
  MEMBER: "member",
  MESSAGE: "message",
  ABORTED: "aborted",
  ENDED: "ended",
} as const;

export type ApprovalBy = (typeof APPROVAL_BY)[keyof typeof APPROVAL_BY];

const ApprovalBySchema = Schema.Literals(Object.values(APPROVAL_BY));

export const APPROVAL_INPUT = {
  TEXT_MAX: 2_000,
  ITEMS_MAX: 50,
} as const;

export const RUNNER_KEPT_PICTURE_KEY = "keptPicture";

export type RunnerPictureAnswer =
  | { readonly picture: WireValue }
  | { readonly omitted: string; readonly byteCount: number };

export const RunnerTokenAnswerSchema = Schema.Struct({
  accessToken: Schema.String,
  chatgptAccountId: Schema.optionalKey(Schema.String),
});

export type RunnerTokenAnswer = typeof RunnerTokenAnswerSchema.Type;

export const RUNNER_TOKEN_QUERY = { RENEW: "renew" } as const;

export const RUNNER_LINES = {
  QUERY: { LAUNCH: "launch", AFTER: "after" },
  HOLD_MS: 20 * 1_000,
} as const;

const LinePlaceSchema = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

export const RunnerLinesAnswerSchema = Schema.Struct({
  lines: Schema.Array(Schema.Struct({ seq: LinePlaceSchema, text: Schema.String })),
});

export type RunnerLinesAnswer = typeof RunnerLinesAnswerSchema.Type;

export const RUNNER_TRANSCRIPTS = {
  CALL: {
    APPEND: "append",
    LOAD: "load",
    LOAD_PAGE: "loadPage",
    LIST_SESSIONS: "listSessions",
    DELETE: "delete",
    LIST_SUBKEYS: "listSubkeys",
    READ_FILE: "readFile",
    UPLOAD_FILE: "uploadFile",
    KEEP_FILE: "keepFile",
    HOLD_SANDBOX: "holdSandbox",
    LET_SANDBOX_GO: "letSandboxGo",
  },
  FILE_TYPE: "application/gzip",
  CODEX_PROJECT: "codex",
  CURSOR_PROJECT: "cursor",
} as const;

export function rolloutSubpathContained(subpath: string): boolean {
  if (!subpath.endsWith(".jsonl") || subpath.includes("\\") || subpath.includes("\0")) {
    return false;
  }

  return subpath
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

const CLAUDE_PROJECT_KEY_CHARS = 200;

export function claudeProjectKey(checkoutPath: string): string {
  const path = checkoutPath.normalize("NFC");
  const key = path.replace(/[^a-zA-Z0-9]/g, "-");

  if (key.length <= CLAUDE_PROJECT_KEY_CHARS) return key;
  let hash = 0;

  for (let index = 0; index < path.length; index += 1) {
    hash = (hash << 5) - hash + path.charCodeAt(index);
    hash |= 0;
  }

  return `${key.slice(0, CLAUDE_PROJECT_KEY_CHARS)}-${Math.abs(hash).toString(36)}`;
}

const TranscriptKeySchema = Schema.Struct({
  projectKey: Schema.String,
  sessionId: Schema.String,
  subpath: Schema.optionalKey(Schema.String),
});

const TranscriptEntrySchema = Schema.Record(Schema.String, Schema.Unknown);

const TranscriptCursorSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);

export const RunnerTranscriptCallSchema = Schema.Union([
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.APPEND),
    key: TranscriptKeySchema,
    entries: Schema.Array(TranscriptEntrySchema),
  }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.LOAD),
    key: TranscriptKeySchema,
  }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE),
    key: TranscriptKeySchema,
    after: Schema.NullOr(TranscriptCursorSchema),
    fromLatestCompaction: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.LIST_SESSIONS),
    projectKey: Schema.String,
  }),
  Schema.Struct({ call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.DELETE), key: TranscriptKeySchema }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.LIST_SUBKEYS),
    key: Schema.Struct({ projectKey: Schema.String, sessionId: Schema.String }),
  }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.READ_FILE),
    key: TranscriptKeySchema,
  }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.UPLOAD_FILE),
    key: TranscriptKeySchema,
  }),
  Schema.Struct({
    call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.KEEP_FILE),
    key: TranscriptKeySchema,
    fileId: wireUuidSchema,
  }),
  Schema.Struct({ call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.HOLD_SANDBOX) }),
  Schema.Struct({ call: Schema.Literal(RUNNER_TRANSCRIPTS.CALL.LET_SANDBOX_GO) }),
]);

export type RunnerTranscriptCall = typeof RunnerTranscriptCallSchema.Type;

export const RunnerTranscriptLoadSchema = Schema.Struct({
  entries: Schema.NullOr(Schema.Array(TranscriptEntrySchema)),
});

export type RunnerTranscriptLoad = typeof RunnerTranscriptLoadSchema.Type;

export const RunnerTranscriptPageSchema = Schema.Struct({
  entries: Schema.Array(TranscriptEntrySchema),
  next: Schema.NullOr(TranscriptCursorSchema),
});

export type RunnerTranscriptPage = typeof RunnerTranscriptPageSchema.Type;

export const RunnerTranscriptSessionsSchema = Schema.Struct({
  sessions: Schema.Array(Schema.Struct({ sessionId: Schema.String, mtime: Schema.Number })),
});

export type RunnerTranscriptSessions = typeof RunnerTranscriptSessionsSchema.Type;

export const RunnerTranscriptSubkeysSchema = Schema.Struct({
  subkeys: Schema.Array(Schema.String),
});

export type RunnerTranscriptSubkeys = typeof RunnerTranscriptSubkeysSchema.Type;

export const RunnerTranscriptFileSchema = Schema.Struct({ url: Schema.NullOr(Schema.String) });

export type RunnerTranscriptFile = typeof RunnerTranscriptFileSchema.Type;

export const RunnerTranscriptUploadSchema = Schema.Struct({
  upload: Schema.NullOr(
    Schema.Struct({
      fileId: Schema.String,
      url: Schema.String,
      headers: Schema.Record(Schema.String, Schema.String),
    }),
  ),
});

export type RunnerTranscriptUpload = typeof RunnerTranscriptUploadSchema.Type;

export const RunnerTranscriptKeptSchema = Schema.Struct({ kept: Schema.Boolean });

export type RunnerTranscriptKept = typeof RunnerTranscriptKeptSchema.Type;

export const IMAGE_MEDIA_TYPE = {
  PNG: "image/png",
  JPEG: "image/jpeg",
  GIF: "image/gif",
  WEBP: "image/webp",
} as const;

const SEQUENCE_MAX = 2 ** 52;

const IntegrationServerSchema = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/)),
  url: Schema.String,
});

export type IntegrationServer = typeof IntegrationServerSchema.Type;

const SequenceSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(SEQUENCE_MAX),
);

const RunnerTraceSchema = Schema.Struct({
  dsn: Schema.String,
  environment: Schema.String,
  release: Schema.optionalKey(Schema.String),
  sentryTrace: Schema.String,
  baggage: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
});

export type RunnerTrace = typeof RunnerTraceSchema.Type;

export const ClaudeCodeConfigSchema = Schema.Struct({
  harness: Schema.optionalKey(Schema.Literal(RUNNER_HARNESS.CLAUDE_CODE)),
  cwd: Schema.String,
  checkout: Schema.optionalKey(Schema.String),
  manager: Schema.optionalKey(Schema.Literal(true)),
  agentId: Schema.optionalKey(Schema.String),
  executable: Schema.String,
  model: Schema.String,
  effort: Schema.optionalKey(EffortSchema),
  fast: Schema.optionalKey(Schema.Boolean),
  promptCacheHour: Schema.optionalKey(Schema.Boolean),
  autoCompactWindow: Schema.optionalKey(Schema.Number),
  append: Schema.String,
  resume: Schema.optionalKey(Schema.String),
  rewindBefore: Schema.optionalKey(Schema.String),
  fork: Schema.optionalKey(Schema.Boolean),
  firstSequence: SequenceSchema,
  eventsUrl: Schema.String,
  mcpUrl: Schema.String,
  mcpToolTimeoutSeconds: Schema.optionalKey(Schema.Number),
  picturesUrl: Schema.optionalKey(Schema.String),
  transcriptsUrl: Schema.optionalKey(Schema.String),
  integrations: Schema.optionalKey(Schema.Array(IntegrationServerSchema)),
  installedSkills: Schema.optionalKey(Schema.String),
  warm: Schema.optionalKey(Schema.Boolean),
  trace: Schema.optionalKey(RunnerTraceSchema),
  warmForMs: Schema.optionalKey(Schema.Number),
  permissionMode: Schema.optionalKey(PermissionModeSchema),
  allowedCommands: Schema.optionalKey(AllowedCommandsSchema),
});

export type ClaudeCodeConfig = typeof ClaudeCodeConfigSchema.Type;

export const CodexConfigSchema = Schema.Struct({
  harness: Schema.Literal(RUNNER_HARNESS.CODEX),
  cwd: Schema.String,
  checkout: Schema.optionalKey(Schema.String),
  manager: Schema.optionalKey(Schema.Literal(true)),
  agentId: Schema.optionalKey(Schema.String),
  executable: Schema.String,
  model: Schema.String,
  effort: Schema.optionalKey(CodexEffortSchema),
  fast: Schema.optionalKey(Schema.Boolean),
  ultrafast: Schema.optionalKey(Schema.Boolean),
  developerInstructions: Schema.String,
  threadId: Schema.optionalKey(Schema.String),
  rewindBefore: Schema.optionalKey(Schema.String),
  fork: Schema.optionalKey(Schema.Boolean),
  firstSequence: SequenceSchema,
  eventsUrl: Schema.String,
  mcpUrl: Schema.String,
  mcpToolTimeoutSeconds: Schema.optionalKey(Schema.Number),
  picturesUrl: Schema.optionalKey(Schema.String),
  transcriptsUrl: Schema.optionalKey(Schema.String),
  integrations: Schema.optionalKey(Schema.Array(IntegrationServerSchema)),
  tokenUrl: Schema.String,
  installedSkills: Schema.optionalKey(Schema.String),
  warm: Schema.optionalKey(Schema.Boolean),
  trace: Schema.optionalKey(RunnerTraceSchema),
  warmForMs: Schema.optionalKey(Schema.Number),
  permissionMode: Schema.optionalKey(PermissionModeSchema),
});

export type CodexConfig = typeof CodexConfigSchema.Type;

export const CursorModelSelectionSchema = Schema.Struct({
  id: Schema.String,
  params: Schema.optionalKey(
    Schema.Array(Schema.Struct({ id: Schema.String, value: Schema.String })),
  ),
  maxMode: Schema.optionalKey(Schema.Boolean),
});

export type CursorModelSelection = typeof CursorModelSelectionSchema.Type;

const CursorPermissionModeSchema = Schema.Literals([
  PERMISSION_MODE.FULL_ACCESS,
  PERMISSION_MODE.AUTO,
]);

export const CURSOR_AGENT_PREFIX = "agent-";

export const CursorConfigSchema = Schema.Struct({
  harness: Schema.Literal(RUNNER_HARNESS.CURSOR),
  cwd: Schema.String,
  checkout: Schema.optionalKey(Schema.String),
  manager: Schema.optionalKey(Schema.Literal(true)),
  agentId: Schema.optionalKey(Schema.String),
  sdk: Schema.String,
  session: Schema.String,
  rewindBefore: Schema.optionalKey(Schema.String),
  fork: Schema.optionalKey(Schema.Boolean),
  model: CursorModelSelectionSchema,
  instructions: Schema.String,
  firstSequence: SequenceSchema,
  eventsUrl: Schema.String,
  mcpUrl: Schema.String,
  mcpToolTimeoutSeconds: Schema.optionalKey(Schema.Number),
  picturesUrl: Schema.optionalKey(Schema.String),
  transcriptsUrl: Schema.optionalKey(Schema.String),
  integrations: Schema.optionalKey(Schema.Array(IntegrationServerSchema)),
  installedSkills: Schema.optionalKey(Schema.String),
  warm: Schema.optionalKey(Schema.Boolean),
  trace: Schema.optionalKey(RunnerTraceSchema),
  warmForMs: Schema.optionalKey(Schema.Number),
  permissionMode: Schema.optionalKey(CursorPermissionModeSchema),
});

export type CursorConfig = typeof CursorConfigSchema.Type;

export const GEMINI_EFFORT = {
  LOW: EFFORT.LOW,
  MEDIUM: EFFORT.MEDIUM,
  HIGH: EFFORT.HIGH,
  XHIGH: EFFORT.XHIGH,
} as const;

export type GeminiEffort = (typeof GEMINI_EFFORT)[keyof typeof GEMINI_EFFORT];

export const AGY_EAGER_TOOL = {
  CHAT_SEND: "chat_send",
  INBOX_POST: "inbox_post",
  MESSAGE_AGENT: "message_agent",
} as const;

const GeminiEffortSchema = Schema.Literals(Object.values(GEMINI_EFFORT));

const AgyToolListingSchema = Schema.Struct({
  names: Schema.Array(Schema.String),
  readOnly: Schema.Array(Schema.String),
});

export type AgyToolListing = typeof AgyToolListingSchema.Type;

export const GeminiConfigSchema = Schema.Struct({
  harness: Schema.Literal(RUNNER_HARNESS.GEMINI),
  cwd: Schema.String,
  checkout: Schema.optionalKey(Schema.String),
  manager: Schema.optionalKey(Schema.Literal(true)),
  executable: Schema.optionalKey(Schema.String),
  agentId: Schema.optionalKey(Schema.String),
  session: Schema.optionalKey(Schema.String),
  model: Schema.String,
  effort: GeminiEffortSchema,
  instructions: Schema.String,
  firstSequence: SequenceSchema,
  eventsUrl: Schema.String,
  mcpUrl: Schema.String,
  mcpToolTimeoutSeconds: Schema.optionalKey(Schema.Number),
  picturesUrl: Schema.optionalKey(Schema.String),
  integrations: Schema.optionalKey(Schema.Array(IntegrationServerSchema)),
  toolLists: Schema.Record(Schema.String, AgyToolListingSchema),
  warm: Schema.optionalKey(Schema.Boolean),
  trace: Schema.optionalKey(RunnerTraceSchema),
  warmForMs: Schema.optionalKey(Schema.Number),
  permissionMode: Schema.optionalKey(PermissionModeSchema),
  allowedCommands: Schema.optionalKey(AllowedCommandsSchema),
  plan: Schema.optionalKey(Schema.Literal(true)),
});

export type GeminiConfig = typeof GeminiConfigSchema.Type;

export const RunnerConfigSchema = Schema.Union([
  CodexConfigSchema,
  CursorConfigSchema,
  GeminiConfigSchema,
  ClaudeCodeConfigSchema,
]);

export type RunnerConfig = typeof RunnerConfigSchema.Type;

export function checkoutOf(config: Pick<RunnerConfig, "cwd" | "checkout">): string {
  return config.checkout ?? config.cwd;
}

const TextBlockSchema = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String });

const Base64ImageBlockSchema = Schema.Struct({
  type: Schema.Literal("image"),
  source: Schema.Struct({
    type: Schema.Literal("base64"),
    media_type: Schema.Literals(Object.values(IMAGE_MEDIA_TYPE)),
    data: Schema.String,
  }),
});

const FileImageBlockSchema = Schema.Struct({
  type: Schema.Literal("image"),
  source: Schema.Struct({
    type: Schema.Literal("file"),
    media_type: Schema.Literals(Object.values(IMAGE_MEDIA_TYPE)),
    path: Schema.String,
  }),
});

export const ResolvedContentBlockSchema = Schema.Union([TextBlockSchema, Base64ImageBlockSchema]);

export type ResolvedContentBlock = typeof ResolvedContentBlockSchema.Type;

export const ContentBlockSchema = Schema.Union([
  TextBlockSchema,
  Base64ImageBlockSchema,
  FileImageBlockSchema,
]);

export type ContentBlock = typeof ContentBlockSchema.Type;

const UuidSchema = Schema.String.check(Schema.isPattern(UUID_PATTERN));

const MessageLineSchema = Schema.Struct({
  type: Schema.Literal(INPUT_LINE.MESSAGE),
  uuid: Schema.optionalKey(UuidSchema),
  content: Schema.Array(ContentBlockSchema),
  resent: Schema.optionalKey(Schema.Boolean),
  compact: Schema.optionalKey(Schema.Boolean),
  goal: Schema.optionalKey(Schema.Boolean),
});

const StopLineSchema = Schema.Struct({
  type: Schema.Literal(INPUT_LINE.STOP),
  launch: Schema.optionalKey(SequenceSchema),
});

const ModelLineSchema = Schema.Struct({
  type: Schema.Literal(INPUT_LINE.MODEL),
  model: Schema.optionalKey(Schema.String),
  effort: Schema.optionalKey(Schema.Union([EffortSchema, CodexEffortSchema])),
  fast: Schema.optionalKey(Schema.Boolean),
  ultrafast: Schema.optionalKey(Schema.Boolean),
  selection: Schema.optionalKey(CursorModelSelectionSchema),
});

const RetireLineSchema = Schema.Struct({
  type: Schema.Literal(INPUT_LINE.RETIRE),
});

const WarmLineSchema = Schema.Struct({
  type: Schema.Literal(INPUT_LINE.WARM),
});

const ApprovalLineSchema = Schema.Struct({
  type: Schema.Literal(INPUT_LINE.APPROVAL),
  requestId: Schema.String,
  decision: ApprovalDecisionSchema,
  message: Schema.optionalKey(Schema.String),
});

export const InputLineSchema = Schema.Union([
  MessageLineSchema,
  StopLineSchema,
  ModelLineSchema,
  RetireLineSchema,
  WarmLineSchema,
  ApprovalLineSchema,
]);

export type InputLine = typeof InputLineSchema.Type;

export const RUNNER_EVENT = {
  ACCEPTED: "vespin_runner_accepted",
  WAITING: "vespin_runner_waiting",
  CONNECTION_LOST: "vespin_runner_connection_lost",
  CONNECTION_RESTORED: "vespin_runner_connection_restored",
  IDLE: "vespin_runner_idle",
  END: "vespin_runner_end",
  APPROVAL_REQUESTED: "vespin_runner_approval_requested",
  APPROVAL_RESOLVED: "vespin_runner_approval_resolved",
  GOAL: "vespin_runner_goal",
  OUT_OF_MEMORY: "vespin_runner_out_of_memory",
} as const;

export const RUNNER_END = {
  TURN_ENDED: "turn_ended",
  STOPPED: "stopped",
  INPUT_CLOSED: "input_closed",
  FAILED: "failed",
  IDLED: "idled",
} as const;

export type RunnerEnd = (typeof RUNNER_END)[keyof typeof RUNNER_END];

export const RUNNER_FAILURE = {
  REFUSED: "refused",
  CRASHED: "crashed",
} as const;

export type RunnerFailure = (typeof RUNNER_FAILURE)[keyof typeof RUNNER_FAILURE];

export interface LaunchFailure {
  readonly failure: RunnerFailure;
  readonly detail: string;
}

export const RUNNER_EXIT = {
  ENDED: 0,
  FAILED: 1,
  UNCONFIGURED: 3,
} as const;

export const RUNNER_CONFIG = {
  WAIT_MS: 2 * 60 * 1_000,
} as const;

export const RUNNER_WARM = {
  IDLE_CAP_MS: 60 * 60 * 1_000,
} as const;

export interface TurnFilesSummary {
  readonly total: number;
  readonly additions: number;
  readonly deletions: number;
}

export interface RunnerIdle {
  readonly type: typeof RUNNER_EVENT.IDLE;
  readonly files?: TurnFilesSummary | undefined;
}

export const CHECKOUT_SNAPSHOT = {
  REF_PREFIX: "refs/vespin/turns/",
  KEEP: 20,
} as const;

export interface CheckoutSnapshot {
  readonly commit: string;
  readonly head?: string | undefined;
  readonly branch?: string | undefined;
}

export interface RunnerAccepted {
  readonly type: typeof RUNNER_EVENT.ACCEPTED;
  readonly uuid: string;
  readonly snapshot?: CheckoutSnapshot | undefined;
}

export interface RunnerWaiting {
  readonly type: typeof RUNNER_EVENT.WAITING;
  readonly background_tasks: readonly BackgroundTaskSummary[];
  readonly session_crons: readonly SessionCronSummary[];
}

export interface RunnerGoal extends GoalNotice {
  readonly type: typeof RUNNER_EVENT.GOAL;
}

export interface RunnerOutOfMemory {
  readonly type: typeof RUNNER_EVENT.OUT_OF_MEMORY;
  readonly callId: string;
  readonly memoryGb: number;
}

export interface RunnerConnectionLost {
  readonly type: typeof RUNNER_EVENT.CONNECTION_LOST;
  readonly host: string;
}

export interface RunnerConnectionRestored {
  readonly type: typeof RUNNER_EVENT.CONNECTION_RESTORED;
  readonly host: string;
  readonly carryOn: boolean;
}

export const RUNNER_RECONNECT = {
  FIRST_WAIT_MS: 5 * 1_000,
  LONGEST_WAIT_MS: 60 * 1_000,
  GIVE_UP_MS: 10 * 60 * 1_000,
  PROBE_TIMEOUT_MS: 5 * 1_000,
} as const;

export const CONNECTION_LOST_DETAIL = {
  GAVE_UP: " could not be reached, and did not answer again within the wait",
  LOST_AGAIN: " could not be reached again before the model answered",
} as const;

export const CURSOR_LOGIN_COMMAND = "cursor-login";

export const CURSOR_SIGNED_OUT_DETAIL = `Grok Build isn't signed in on this Mac. Run vespin-host ${CURSOR_LOGIN_COMMAND} in Terminal there and approve the sign-in in your browser, then send a message.`;

export const CURSOR_KEY_REFUSED = "cursor_key_refused";

const CURSOR_KEY_REFUSED_CODES: ReadonlySet<string> = new Set([
  "BAD_API_KEY",
  "BAD_USER_API_KEY",
  "UNAUTHORIZED",
  "NOT_LOGGED_IN",
  "INVALID_AUTH_ID",
  "AUTH_TOKEN_NOT_FOUND",
  "AUTH_TOKEN_EXPIRED",
  "NOT_HIGH_ENOUGH_PERMISSIONS",
  "AGENT_REQUIRES_LOGIN",
  "unauthenticated",
  "permission_denied",
]);

const CURSOR_AUTHENTICATION_ERROR = "AuthenticationError";

export const CURSOR_PLAN_REQUIRED = "plan_required";

const CURSOR_REFUSED_ERRORS: ReadonlySet<string> = new Set([
  "ConfigurationError",
  "IntegrationNotConnectedError",
  "FeatureUnavailableError",
]);

function cursorKeyRefused(cause: unknown): boolean {
  if (!Predicate.isObject(cause)) return false;

  const coded =
    Predicate.hasProperty(cause, "code") &&
    Predicate.isString(cause.code) &&
    CURSOR_KEY_REFUSED_CODES.has(cause.code);

  return (
    coded || (Predicate.hasProperty(cause, "name") && cause.name === CURSOR_AUTHENTICATION_ERROR)
  );
}

function cursorPlanRequired(cause: unknown): boolean {
  return (
    Predicate.isObject(cause) &&
    Predicate.hasProperty(cause, "code") &&
    cause.code === CURSOR_PLAN_REQUIRED
  );
}

function cursorLaunchRefused(cause: unknown): boolean {
  return (
    Predicate.isObject(cause) &&
    Predicate.hasProperty(cause, "name") &&
    Predicate.isString(cause.name) &&
    CURSOR_REFUSED_ERRORS.has(cause.name)
  );
}

export function cursorFailureOf(cause: unknown): LaunchFailure {
  const said =
    Predicate.isObject(cause) &&
    Predicate.hasProperty(cause, "message") &&
    Predicate.isString(cause.message)
      ? cause.message
      : String(cause);

  if (cursorKeyRefused(cause)) {
    return { failure: RUNNER_FAILURE.REFUSED, detail: `${CURSOR_KEY_REFUSED} ${said}` };
  }

  if (cursorPlanRequired(cause)) {
    const lead = `[${CURSOR_PLAN_REQUIRED}] `;

    return {
      failure: RUNNER_FAILURE.REFUSED,
      detail: said.startsWith(lead) ? said : `${lead}${said}`,
    };
  }

  return {
    failure: cursorLaunchRefused(cause) ? RUNNER_FAILURE.REFUSED : RUNNER_FAILURE.CRASHED,
    detail: said,
  };
}

export function connectionLostFailure(
  host: string,
  detail: (typeof CONNECTION_LOST_DETAIL)[keyof typeof CONNECTION_LOST_DETAIL],
): string {
  return `${host}${detail}`;
}

export const RUNNER_CONTROL = {
  ANSWER_MS: 5 * 1_000,
} as const;

export const RUNNER_UNANSWERED = {
  SILENCE_MS: 5 * 60 * 1_000,
} as const;

export const RUNNER_BACKGROUND_WAIT = {
  QUIET_MS: 60 * 60 * 1_000,
} as const;

export const CURSOR_SILENT_DETAIL = `Grok Build stopped answering for ${RUNNER_UNANSWERED.SILENCE_MS / 60_000} minutes, so the turn was ended. Send a message to try again.`;

export const GEMINI_UNANSWERED = {
  SILENCE_MS: 12 * 60 * 1_000,
} as const;

export const GEMINI_TOOLS_MISSING_DETAIL =
  "Gemini could not load the workspace's tools as it started, so it could not reply. Send a message to try again, or switch this agent to a Claude or GPT model.";

export const GEMINI_SILENT_DETAIL = `Gemini stopped answering for ${GEMINI_UNANSWERED.SILENCE_MS / 60_000} minutes, so the turn was ended. Send a message to try again.`;

export const GEMINI_PLAN_SIGNED_OUT_DETAIL =
  "Gemini could not sign in to your Google AI plan. Reconnect it in Settings › Agents.";

export const GEMINI_SESSION_LOST_DETAIL = "agy no longer holds the agent's session.";

export interface RunnerEndEvent {
  readonly type: typeof RUNNER_EVENT.END;
  readonly reason: RunnerEnd;
  readonly failure?: RunnerFailure;
  readonly detail?: string;
  readonly files?: TurnFilesSummary | undefined;
}

export const RunnerApprovalRequestedSchema = Schema.Struct({
  type: Schema.Literal(RUNNER_EVENT.APPROVAL_REQUESTED),
  requestId: Schema.String,
  toolUseId: Schema.String,
  agentId: Schema.optionalKey(Schema.String),
  toolName: Schema.String,
  title: Schema.String,
  description: Schema.optionalKey(Schema.String),
  input: Schema.Record(Schema.String, Schema.Unknown),
  commandPrefix: Schema.optionalKey(Schema.Array(Schema.String)),
});

export type RunnerApprovalRequested = typeof RunnerApprovalRequestedSchema.Type;

export const RunnerApprovalResolvedSchema = Schema.Struct({
  type: Schema.Literal(RUNNER_EVENT.APPROVAL_RESOLVED),
  requestId: Schema.String,
  decision: ApprovalDecisionSchema,
  by: ApprovalBySchema,
});

export type RunnerApprovalResolved = typeof RunnerApprovalResolvedSchema.Type;

export type CodexNotification = ServerNotification;

export const CODEX_ERROR_INFO = {
  CONTEXT_WINDOW_EXCEEDED: "contextWindowExceeded",
  SESSION_BUDGET_EXCEEDED: "sessionBudgetExceeded",
  USAGE_LIMIT_EXCEEDED: "usageLimitExceeded",
  RATE_LIMIT_EXCEEDED: "rateLimitExceeded",
  FLEX_UNAVAILABLE: "flexUnavailable",
  SERVER_OVERLOADED: "serverOverloaded",
  MODEL_NOT_FOUND: "modelNotFound",
  CYBER_POLICY: "cyberPolicy",
  MISALIGNMENT_POLICY_VIOLATION: "misalignmentPolicyViolation",
  TOO_MANY_DENIALS: "tooManyDenials",
  HTTP_CONNECTION_FAILED: "httpConnectionFailed",
  RESPONSE_STREAM_CONNECTION_FAILED: "responseStreamConnectionFailed",
  INTERNAL_SERVER_ERROR: "internalServerError",
  UNAUTHORIZED: "unauthorized",
  BAD_REQUEST: "badRequest",
  THREAD_ROLLBACK_FAILED: "threadRollbackFailed",
  SANDBOX_ERROR: "sandboxError",
  RESPONSE_STREAM_DISCONNECTED: "responseStreamDisconnected",
  RESPONSE_TOO_MANY_FAILED_ATTEMPTS: "responseTooManyFailedAttempts",
  ACTIVE_TURN_NOT_STEERABLE: "activeTurnNotSteerable",
  OTHER: "other",
} as const;

export type CodexErrorKind = (typeof CODEX_ERROR_INFO)[keyof typeof CODEX_ERROR_INFO];

const CodexErrorKindSchema = Schema.Literals(Object.values(CODEX_ERROR_INFO));
const decodeCodexErrorKind = Schema.decodeUnknownOption(CodexErrorKindSchema);

export function codexErrorKind(
  info: CodexErrorInfo | WireValue | undefined,
): CodexErrorKind | undefined {
  const named = Predicate.isString(info)
    ? info
    : Predicate.isObjectOrArray(info) && Object.keys(info).length === 1
      ? Object.keys(info)[0]
      : undefined;

  return Option.getOrUndefined(decodeCodexErrorKind(named));
}

export type ClaudeCodeMessage = SDKMessage;

export const CURSOR_MODEL_CALL = "model_call";

export interface CursorModelCall {
  readonly type: typeof CURSOR_MODEL_CALL;
  readonly agent_id: string;
  readonly model_call_id: string;
  readonly usage: ModelCallCompletedUpdate["usage"];
}

export type CursorMessage = CursorSdkMessage | CursorModelCall;

export const GEMINI_EVENT = {
  SESSION: "gemini_session",
  PROMPT_ENDED: "gemini_prompt_ended",
  QUOTA: "gemini_quota",
  MODELS: "gemini_models",
} as const;

export interface GeminiSessionOpened {
  readonly type: typeof GEMINI_EVENT.SESSION;
  readonly sessionId: string;
  readonly made: boolean;
  readonly modelId: string;
}

export interface GeminiPromptEnded {
  readonly type: typeof GEMINI_EVENT.PROMPT_ENDED;
  readonly sessionId: string;
  readonly stopReason: string;
  readonly usage?: WireValue;
  readonly compact?: true;
}

export interface GeminiQuotaWindow {
  readonly usedPercent: number;
  readonly windowMins: number;
  readonly model?: string;
  readonly resetsAt?: number;
}

export interface GeminiQuotaRead {
  readonly type: typeof GEMINI_EVENT.QUOTA;
  readonly windows: readonly GeminiQuotaWindow[];
  readonly failed?: true;
}

export interface GeminiModelsRead {
  readonly type: typeof GEMINI_EVENT.MODELS;
  readonly models: readonly string[];
}

export const ACP_SESSION_UPDATE = "session/update";

export const ACP_UPDATE = {
  USER_MESSAGE_CHUNK: "user_message_chunk",
  AGENT_MESSAGE_CHUNK: "agent_message_chunk",
  AGENT_THOUGHT_CHUNK: "agent_thought_chunk",
  TOOL_CALL: "tool_call",
  TOOL_CALL_UPDATE: "tool_call_update",
  PLAN: "plan",
  USAGE_UPDATE: "usage_update",
} as const;

export interface AcpNotification {
  readonly jsonrpc?: "2.0";
  readonly method: typeof ACP_SESSION_UPDATE;
  readonly params: { readonly sessionId: string; readonly update: WireValue };
}

export const GEMINI_SESSION_UPDATE = ACP_SESSION_UPDATE;

export const GEMINI_UPDATE = ACP_UPDATE;

export type GeminiNotification = AcpNotification;

export type GeminiMessage =
  | GeminiNotification
  | GeminiSessionOpened
  | GeminiPromptEnded
  | GeminiQuotaRead
  | GeminiModelsRead;

export type RunnerMessage =
  | ClaudeCodeMessage
  | CodexNotification
  | CursorMessage
  | GeminiMessage
  | RunnerAccepted
  | RunnerWaiting
  | RunnerConnectionLost
  | RunnerConnectionRestored
  | RunnerIdle
  | RunnerEndEvent
  | RunnerApprovalRequested
  | RunnerApprovalResolved
  | RunnerGoal
  | RunnerOutOfMemory;

export interface RunnerEvent {
  readonly sequence: number;
  readonly message: RunnerMessage;
}

export interface RunnerEventBatch {
  readonly events: readonly RunnerEvent[];
}

export const RUNNER_EVENTS_MAX_BYTES = 4 * 1024 * 1024;

export const RUNNER_HEARTBEAT = {
  EVERY_MS: 60 * 1_000,
  TIMEOUT_MS: 30 * 1_000,
} as const;
