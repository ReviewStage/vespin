import { type ClaudeCodeMessage, parseMcpToolName } from "@repo/agent-runner/protocol";
import { CLAUDE_CODE_TOOL, claudeCodeWorkspaceTool } from "@repo/features/agent-tools";
import { redactCredentials } from "@repo/features/credential-redaction";
import { integrationOfRemoteTool } from "@repo/features/integration-wire";
import { toolSummaryOf } from "@repo/features/turn-activity";
import type { ToolCallSettlement } from "@repo/features/turn-run";
import {
  type UnparsedWireValue,
  type WireRecord,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import { USAGE_LIMIT_AGENT } from "@repo/wire/ui-messages";
import { Option, Predicate, Schema } from "effect";
import { storedServerCall } from "../../integrations/connection-tools.js";
import {
  NATIVE_MOMENT,
  type NativeContextUsage,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
} from "./native-moments.js";
import {
  type BlocksAnswer,
  blocksAnswer,
  FAILURE_CHARS,
  runnerMoments,
  toolAnswerSettlement,
  usageLimitSettlement,
  watchedOfMeta,
  workspaceAnswerText,
} from "./runner-moments.js";

const DESCRIBED_COMMANDS: ReadonlySet<string> = new Set([
  CLAUDE_CODE_TOOL.BASH,
  CLAUDE_CODE_TOOL.MONITOR,
]);

const COMMAND_DESCRIPTION = "description";

const TextBlockSchema = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String });

const ThinkingBlockSchema = Schema.Struct({
  type: Schema.Literal("thinking"),
  thinking: Schema.String,
});

const ToolUseBlockSchema = Schema.Struct({
  type: Schema.Literal("tool_use"),
  id: Schema.String,
  name: Schema.String,
  input: WireValueSchema,
});

const ToolResultBlockSchema = Schema.Struct({
  type: Schema.Literal("tool_result"),
  tool_use_id: Schema.String,
  content: Schema.optionalKey(Schema.Union([Schema.String, Schema.Array(WireValueSchema)])),
  is_error: Schema.optionalKey(Schema.Boolean),
});

const readTextBlock = Schema.decodeUnknownOption(TextBlockSchema);
const readThinkingBlock = Schema.decodeUnknownOption(ThinkingBlockSchema);
const readToolUseBlock = Schema.decodeUnknownOption(ToolUseBlockSchema);
const readToolResultBlock = Schema.decodeUnknownOption(ToolResultBlockSchema);

const readEnvelope = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.String,
    subtype: Schema.optionalKey(Schema.String),
    parent_tool_use_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

const readInit = Schema.decodeUnknownOption(Schema.Struct({ session_id: Schema.String }));

const readCompactBoundary = Schema.decodeUnknownOption(
  Schema.Struct({
    compact_metadata: Schema.optionalKey(
      Schema.Struct({ pre_tokens: Schema.optionalKey(Schema.Number) }),
    ),
  }),
);

const readMirrorError = Schema.decodeUnknownOption(
  Schema.Struct({ key: Schema.Struct({ sessionId: Schema.String }) }),
);

const readRefusal = Schema.decodeUnknownOption(
  Schema.Struct({
    api_refusal_category: Schema.optionalKey(Schema.NullOr(Schema.String)),
    api_refusal_explanation: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

const readRefusalFallback = Schema.decodeUnknownOption(
  Schema.Struct({
    original_model: Schema.String,
    fallback_model: Schema.String,
    scope: Schema.optionalKey(Schema.String),
  }),
);

const readCompactResult = Schema.decodeUnknownOption(
  Schema.Struct({
    compact_result: Schema.optionalKey(Schema.String),
    compact_error: Schema.optionalKey(Schema.String),
  }),
);

const readOutcome = Schema.decodeUnknownOption(
  Schema.Struct({
    status: Schema.optionalKey(Schema.String),
    outcome: Schema.optionalKey(Schema.String),
  }),
);

const readInformational = Schema.decodeUnknownOption(
  Schema.Struct({
    level: Schema.optionalKey(Schema.String),
    prevent_continuation: Schema.optionalKey(Schema.Boolean),
  }),
);

const readFilesPersisted = Schema.decodeUnknownOption(
  Schema.Struct({ failed: Schema.Array(Schema.Unknown) }),
);

const readSessionWritesLost = Schema.decodeUnknownOption(
  Schema.Struct({ error_code: Schema.String, lost: Schema.Array(Schema.String) }),
);

const COUNT = Schema.optionalKey(Schema.NullOr(Schema.Number));

const MessageUsageSchema = Schema.Struct({
  input_tokens: COUNT,
  output_tokens: COUNT,
  cache_read_input_tokens: COUNT,
  cache_creation_input_tokens: COUNT,
});

const readAssistant = Schema.decodeUnknownOption(
  Schema.Struct({
    error: Schema.optionalKey(Schema.String),
    api_error_status: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    api_error_type: Schema.optionalKey(Schema.NullOr(Schema.String)),
    message: Schema.Struct({
      id: Schema.optionalKey(Schema.String),
      content: Schema.Array(WireValueSchema),
      usage: Schema.optionalKey(Schema.NullOr(MessageUsageSchema)),
    }),
  }),
);

const readUser = Schema.decodeUnknownOption(
  Schema.Struct({
    message: Schema.Struct({
      content: Schema.Union([Schema.String, Schema.Array(Schema.Unknown)]),
    }),
    tool_use_result: Schema.optionalKey(Schema.Unknown),
  }),
);

const AGENT_ASYNC_LAUNCHED = "async_launched";

const readAgentOutputStatus = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

const AGENT_LAUNCHED_WORDS = "Async agent launched";

const readTaskNotification = Schema.decodeUnknownOption(
  Schema.Struct({
    tool_use_id: Schema.optionalKey(Schema.String),
    status: Schema.String,
    reason: Schema.optionalKey(Schema.String),
    summary: Schema.optionalKey(Schema.String),
  }),
);

const TASK_FAILED = "failed";

const TASK_ORPHANED = "worker_restart";

const SESSION_NOT_FOUND = "No conversation found with session ID";

const readStreamEvent = Schema.decodeUnknownOption(
  Schema.Struct({
    event: Schema.Struct({
      type: Schema.String,
      message: Schema.optionalKey(Schema.Struct({ id: Schema.String })),
      delta: Schema.optionalKey(
        Schema.Struct({
          type: Schema.String,
          text: Schema.optionalKey(Schema.String),
          thinking: Schema.optionalKey(Schema.String),
        }),
      ),
    }),
  }),
);

const ResultSchema = Schema.Struct({
  subtype: Schema.String,
  is_error: Schema.optionalKey(Schema.Boolean),
  errors: Schema.optionalKey(Schema.Array(Schema.String)),
  api_error_status: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  result: Schema.optionalKey(Schema.String),
  usage: Schema.optionalKey(MessageUsageSchema),
});

const readResult = Schema.decodeUnknownOption(ResultSchema);

const readRateLimit = Schema.decodeUnknownOption(
  Schema.Struct({
    rate_limit_info: Schema.Struct({
      status: Schema.String,
      rateLimitType: Schema.optionalKey(Schema.String),
      resetsAt: Schema.optionalKey(Schema.Number),
      utilization: Schema.optionalKey(Schema.Number),
    }),
  }),
);

const SDK_MESSAGE = {
  SYSTEM: "system",
  ASSISTANT: "assistant",
  USER: "user",
  STREAM_EVENT: "stream_event",
  RESULT: "result",
  RATE_LIMIT: "rate_limit_event",
} as const;

type SdkSystemSubtype = Extract<ClaudeCodeMessage, { type: "system" }>["subtype"];

const SYSTEM_SUBTYPE = {
  INIT: "init",
  COMPACT_BOUNDARY: "compact_boundary",
  TASK_NOTIFICATION: "task_notification",
  MIRROR_ERROR: "mirror_error",
  MODEL_REFUSAL_NO_FALLBACK: "model_refusal_no_fallback",
  MODEL_REFUSAL_FALLBACK: "model_refusal_fallback",
  STATUS: "status",
  PLUGIN_INSTALL: "plugin_install",
  HOOK_RESPONSE: "hook_response",
  INFORMATIONAL: "informational",
  FILES_PERSISTED: "files_persisted",
  SESSION_WRITES_LOST: "session_writes_lost",
} as const satisfies Record<string, SdkSystemSubtype>;

const SYSTEM_PASSED_OVER = {
  api_retry: true,
  permission_denied: true,
  task_updated: true,
  task_started: true,
  task_progress: true,
  background_tasks_changed: true,
  hook_started: true,
  hook_progress: true,
  control_request_progress: true,
  local_command_output: true,
  elicitation_complete: true,
  commands_changed: true,
  notification: true,
  session_state_changed: true,
  thinking_tokens: true,
  memory_recall: true,
  worker_shutting_down: true,
} as const satisfies Record<
  Exclude<SdkSystemSubtype, (typeof SYSTEM_SUBTYPE)[keyof typeof SYSTEM_SUBTYPE]>,
  true
>;

const PASSED_OVER: ReadonlySet<string> = new Set(Object.keys(SYSTEM_PASSED_OVER));

const COMPACT_FAILED = "failed";

const OUTCOME_FAILED: ReadonlySet<string> = new Set(["failed", "error"]);

const INFORMATIONAL_WARNING = "warning";

const RATE_LIMIT_REFUSED = "rejected";

const WEEK_MINS = 7 * 24 * 60;

const RATE_LIMIT_WINDOWS: ReadonlyMap<
  string,
  { readonly windowMins: number; readonly model?: string }
> = new Map([
  ["five_hour", { windowMins: 5 * 60 }],
  ["seven_day", { windowMins: WEEK_MINS }],
  ["seven_day_opus", { windowMins: WEEK_MINS, model: "Opus" }],
  ["seven_day_sonnet", { windowMins: WEEK_MINS, model: "Sonnet" }],
]);

type AssistantError = NonNullable<Extract<ClaudeCodeMessage, { type: "assistant" }>["error"]>;

const CREDENTIAL_REFUSED = "authentication_failed" satisfies AssistantError;

const HTTP_FORBIDDEN = 403;

const HTTP_NOT_FOUND = 404;

const PROVIDER_FORBIDDEN = "permission_error";

const SUBSCRIPTION_REFUSED_BY_ORG = "oauth_org_not_allowed" satisfies AssistantError;

const BILLING_REFUSED = "billing_error";

const RATE_LIMITED = "rate_limit" satisfies AssistantError;

type StoredClaudeCodeCallResult = { readonly name: string; readonly input: UnparsedWireValue };

function storedClaudeCodeCall(
  callId: string,
  name: string,
  input: WireValue,
): StoredClaudeCodeCallResult {
  const workspaceTool = claudeCodeWorkspaceTool(name);

  if (workspaceTool !== undefined) return { name: workspaceTool, input };

  const mcp = parseMcpToolName(name);

  const integration =
    mcp === undefined ? undefined : storedServerCall(mcp.server, mcp.tool, input, callId);

  return integration ?? { name, input };
}

const CLI_TOOL_NAMES: ReadonlySet<string> = new Set(Object.values(CLAUDE_CODE_TOOL));

function answerText(content: string | readonly WireValue[] | undefined): string {
  if (content === undefined) return "";

  if (Predicate.isString(content)) return content;

  return content
    .flatMap((block) =>
      Option.match(readTextBlock(block), { onSome: ({ text }) => [text], onNone: () => [] }),
    )
    .join("\n");
}

function cliAnswer(content: string | readonly WireValue[] | undefined): BlocksAnswer {
  if (content === undefined) return { text: "", pictures: [] };

  return Predicate.isString(content) ? { text: content, pictures: [] } : blocksAnswer(content);
}

const readMcpMeta = Schema.decodeUnknownOption(Schema.Struct({ _meta: WireValueSchema }));

function settlementOf(
  storedName: string,
  content: string | readonly WireValue[] | undefined,
  isError: boolean,
  watched: WireRecord | undefined,
): ToolCallSettlement {
  const workspaceTool =
    !CLI_TOOL_NAMES.has(storedName) && integrationOfRemoteTool(storedName) === undefined;

  if (!workspaceTool) {
    const { text, pictures } = cliAnswer(content);

    return toolAnswerSettlement({ workspaceTool: false, text, output: text, pictures }, isError);
  }

  const text = Predicate.isString(content) ? content : workspaceAnswerText(content ?? []);

  return toolAnswerSettlement({ workspaceTool: true, name: storedName, text, watched }, isError);
}

function contextOf(usage: typeof MessageUsageSchema.Type): NativeContextUsage {
  const cachedInputTokens = counted(usage.cache_read_input_tokens);
  const cacheWriteTokens = counted(usage.cache_creation_input_tokens);

  return {
    inputTokens: counted(usage.input_tokens) + cachedInputTokens + cacheWriteTokens,
    outputTokens: counted(usage.output_tokens),
    cachedInputTokens,
    cacheWriteTokens,
  };
}

function assistantMoments(message: WireValue): readonly NativeMoment[] {
  const read = readAssistant(message);

  if (Option.isNone(read)) return [];

  if (read.value.error === RATE_LIMITED) return [];
  const { id, content, usage } = read.value.message;

  const moments: NativeMoment[] = [
    id === undefined ? { kind: NATIVE_MOMENT.STEP } : { kind: NATIVE_MOMENT.STEP, key: id },
  ];

  if (usage !== undefined && usage !== null) {
    moments.push({ kind: NATIVE_MOMENT.CONTEXT, usage: contextOf(usage) });
  }

  const { error, api_error_status, api_error_type } = read.value;

  const forbiddenOnTheWay =
    api_error_status === HTTP_FORBIDDEN && api_error_type !== PROVIDER_FORBIDDEN;

  if (error === CREDENTIAL_REFUSED && !forbiddenOnTheWay) {
    moments.push({ kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.INVALID });
  }

  if (error === SUBSCRIPTION_REFUSED_BY_ORG) {
    moments.push({ kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.INELIGIBLE });
  }

  if (error === BILLING_REFUSED) {
    moments.push({ kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.LIMIT_REACHED });
  }

  for (const block of content) {
    const text = readTextBlock(block);

    if (Option.isSome(text)) {
      moments.push({ kind: NATIVE_MOMENT.TEXT, text: text.value.text });
      continue;
    }

    const thinking = readThinkingBlock(block);

    if (Option.isSome(thinking)) {
      if (thinking.value.thinking.trim().length > 0) {
        moments.push({ kind: NATIVE_MOMENT.REASONING, text: thinking.value.thinking });
      }

      continue;
    }

    const call = readToolUseBlock(block);

    if (Option.isSome(call)) {
      const { id, name, input } = call.value;
      const stored = storedClaudeCodeCall(id, name, input);

      const summary = DESCRIBED_COMMANDS.has(name)
        ? toolSummaryOf(stored.input, COMMAND_DESCRIPTION)
        : undefined;

      moments.push({
        kind: NATIVE_MOMENT.TOOL_STARTED,
        callId: id,
        ...stored,
        ...(summary === undefined ? undefined : { summary }),
      });
    }
  }

  return moments;
}

function backgrounded(
  output: ReturnType<typeof readAgentOutputStatus>,
  content: string | readonly WireValue[] | undefined,
): boolean {
  const status = Option.map(output, (read) => read.status);

  if (Option.isSome(status)) return status.value === AGENT_ASYNC_LAUNCHED;

  return answerText(content).trimStart().startsWith(AGENT_LAUNCHED_WORDS);
}

function userMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const read = readUser(message);

  if (Option.isNone(read)) return [];
  const { content } = read.value.message;

  if (Predicate.isString(content)) return [];
  const moments: NativeMoment[] = [];

  const answers = content.filter((block) => Option.isSome(readToolResultBlock(block)));

  const watched =
    answers.length === 1
      ? Option.getOrUndefined(
          Option.map(readMcpMeta(read.value.tool_use_result), ({ _meta }) => watchedOfMeta(_meta)),
        )
      : undefined;

  for (const block of content) {
    const answer = readToolResultBlock(block);

    if (Option.isNone(answer)) continue;
    const name = held.callName(answer.value.tool_use_id);

    if (name === undefined) continue;

    if (
      name === CLAUDE_CODE_TOOL.AGENT &&
      answer.value.is_error !== true &&
      backgrounded(readAgentOutputStatus(read.value.tool_use_result), answer.value.content)
    ) {
      const callId = answer.value.tool_use_id;
      moments.push({ kind: NATIVE_MOMENT.SUBAGENT_RUNNING, callId, key: callId });
      continue;
    }

    const failed = answer.value.is_error === true;
    moments.push({
      kind: NATIVE_MOMENT.TOOL_SETTLED,
      callId: answer.value.tool_use_id,
      settlement:
        failed && name === CLAUDE_CODE_TOOL.AGENT && held.planLimited
          ? usageLimitSettlement(USAGE_LIMIT_AGENT.CLAUDE)
          : settlementOf(name, answer.value.content, failed, watched),
    });
  }

  return moments.length === 0 ? [] : [...moments, { kind: NATIVE_MOMENT.STEP_CLOSED }];
}

function streamMoments(message: WireValue): readonly NativeMoment[] {
  const read = readStreamEvent(message);

  if (Option.isNone(read)) return [];
  const { type, message: started, delta } = read.value.event;

  if (type === "message_start" && started !== undefined) {
    return [{ kind: NATIVE_MOMENT.STEP, key: started.id }];
  }

  if (type === "content_block_delta" && delta?.type === "text_delta" && delta.text !== undefined) {
    return [{ kind: NATIVE_MOMENT.STEP }, { kind: NATIVE_MOMENT.TEXT_DELTA, text: delta.text }];
  }

  if (type === "content_block_delta" && delta?.type === "thinking_delta" && delta.thinking) {
    return [{ kind: NATIVE_MOMENT.THINKING_HEARD, text: delta.thinking }];
  }

  return [];
}

function counted(value: number | null | undefined): number {
  return value ?? 0;
}

function failureOf(result: typeof ResultSchema.Type): string {
  const { subtype, api_error_status, errors, result: said } = result;

  const status =
    api_error_status === undefined || api_error_status === null ? [] : [String(api_error_status)];

  const words = [subtype, ...status, ...(errors ?? [])].join(" ");
  const failure = said === undefined || said.trim() === "" ? words : `${words}: ${said}`;

  return redactCredentials(failure).slice(0, FAILURE_CHARS);
}

function withSessionLost(moments: readonly NativeMoment[]): readonly NativeMoment[] {
  const lost = moments.some(
    (moment) =>
      (moment.kind === NATIVE_MOMENT.RESULT && moment.failure?.includes(SESSION_NOT_FOUND)) ||
      (moment.kind === NATIVE_MOMENT.ENDED && moment.detail?.includes(SESSION_NOT_FOUND)),
  );

  if (!lost) return moments;
  const end = moments.findIndex((moment) => moment.kind === NATIVE_MOMENT.ENDED);
  const at = end === -1 ? moments.length : end;

  return [...moments.slice(0, at), { kind: NATIVE_MOMENT.SESSION_LOST }, ...moments.slice(at)];
}

function resultMoments(message: WireValue): readonly NativeMoment[] {
  const read = readResult(message);

  if (Option.isNone(read)) return [{ kind: NATIVE_MOMENT.RESULT }];
  const { is_error, usage, api_error_status } = read.value;
  const moments: NativeMoment[] = [];

  if (usage !== undefined) {
    const cachedInputTokens = counted(usage.cache_read_input_tokens);
    const cacheWriteTokens = counted(usage.cache_creation_input_tokens);
    moments.push({
      kind: NATIVE_MOMENT.USAGE,
      usage: {
        inputTokens: counted(usage.input_tokens) + cachedInputTokens + cacheWriteTokens,
        outputTokens: counted(usage.output_tokens),
        cachedInputTokens,
        reasoningTokens: 0,
        cacheWriteTokens,
      },
    });
  }

  const failed = is_error === true;
  moments.push(
    failed
      ? {
          kind: NATIVE_MOMENT.RESULT,
          failure: failureOf(read.value),
          ...(api_error_status === HTTP_FORBIDDEN ? { forbidden: true } : undefined),
          ...(api_error_status === HTTP_NOT_FOUND ? { planExcludesModel: true } : undefined),
        }
      : { kind: NATIVE_MOMENT.RESULT },
  );

  if (!failed) moments.push({ kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.VERIFIED });
  moments.push({ kind: NATIVE_MOMENT.STEP_CLOSED });

  return moments;
}

function rateLimitMoments(message: WireValue): readonly NativeMoment[] {
  const read = readRateLimit(message);

  if (Option.isNone(read)) return [];
  const { status, rateLimitType, resetsAt, utilization } = read.value.rate_limit_info;
  const resetsAtMs = resetsAt === undefined ? undefined : resetsAt * 1000;
  const words = [`rate_limit_${status}`];

  if (rateLimitType !== undefined) words.push(rateLimitType);

  if (resetsAtMs !== undefined) words.push(`resets ${new Date(resetsAtMs).toISOString()}`);
  const refused = status === RATE_LIMIT_REFUSED;
  const window = rateLimitType === undefined ? undefined : RATE_LIMIT_WINDOWS.get(rateLimitType);

  return [
    ...(utilization === undefined || window === undefined
      ? []
      : [
          {
            kind: NATIVE_MOMENT.PLAN_USAGE,
            usedPercent: utilization * 100,
            ...window,
            ...(resetsAtMs !== undefined && { resetsAt: resetsAtMs }),
          } as const,
        ]),
    {
      kind: NATIVE_MOMENT.RATE_LIMIT,
      refused,
      detail: words.join(" "),
      ...(refused && resetsAtMs !== undefined ? { resetsAt: resetsAtMs } : undefined),
    },
    ...(refused ? [{ kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.LIMIT_REACHED } as const] : []),
  ];
}

function taskNotificationMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const read = readTaskNotification(message);

  if (Option.isNone(read) || read.value.tool_use_id === undefined) return [];
  const { tool_use_id, status, reason, summary } = read.value;
  const text = summary === undefined || summary.trim() === "" ? status : summary;
  const failed = status === TASK_FAILED || reason === TASK_ORPHANED;

  return [
    {
      kind: NATIVE_MOMENT.SUBAGENT_ENDED,
      key: tool_use_id,
      settlement:
        failed && held.planLimited
          ? usageLimitSettlement(USAGE_LIMIT_AGENT.CLAUDE)
          : toolAnswerSettlement({ workspaceTool: false, text, output: text }, failed),
    },
  ];
}

function keptWords(words: readonly (string | null | undefined)[]): string {
  const said = words.filter((word) => word !== undefined && word !== null && word.trim() !== "");

  return redactCredentials(said.join(" ")).slice(0, FAILURE_CHARS);
}

function refusalMoments(message: WireValue): readonly NativeMoment[] {
  const read = Option.getOrUndefined(readRefusal(message));
  const words = [SYSTEM_SUBTYPE.MODEL_REFUSAL_NO_FALLBACK, read?.api_refusal_category];
  const explanation = read?.api_refusal_explanation;
  const detail = keptWords(words);

  return [
    {
      kind: NATIVE_MOMENT.REFUSED,
      detail:
        explanation === undefined || explanation === null || explanation.trim() === ""
          ? detail
          : keptWords([`${detail}:`, explanation]),
    },
  ];
}

function statusMoments(message: WireValue): readonly NativeMoment[] {
  const read = readCompactResult(message);

  if (Option.isNone(read) || read.value.compact_result !== COMPACT_FAILED) return [];

  return [
    {
      kind: NATIVE_MOMENT.COMPACTION_FAILED,
      detail: keptWords(["compaction failed:", read.value.compact_error]),
    },
  ];
}

function noted(said: string): readonly NativeMoment[] {
  return [{ kind: NATIVE_MOMENT.NOTED, said }];
}

function failureNoticeMoments(
  subtype: SdkSystemSubtype,
  message: WireValue,
): readonly NativeMoment[] {
  switch (subtype) {
    case SYSTEM_SUBTYPE.MODEL_REFUSAL_FALLBACK:
      return Option.match(readRefusalFallback(message), {
        onSome: ({ original_model, fallback_model, scope }) =>
          noted(
            `${subtype}: ${original_model} refused, retried on ${fallback_model} (scope ${scope ?? "session"})`,
          ),
        onNone: () => noted(subtype),
      });
    case SYSTEM_SUBTYPE.PLUGIN_INSTALL:
    case SYSTEM_SUBTYPE.HOOK_RESPONSE: {
      const read = Option.getOrUndefined(readOutcome(message));
      const outcome = read?.status ?? read?.outcome;

      return outcome !== undefined && OUTCOME_FAILED.has(outcome)
        ? noted(`${subtype}: ${outcome}`)
        : [];
    }

    case SYSTEM_SUBTYPE.INFORMATIONAL: {
      const read = Option.getOrUndefined(readInformational(message));
      const stopped = read?.prevent_continuation === true;

      return read?.level === INFORMATIONAL_WARNING || stopped
        ? noted(`${subtype}: ${read.level ?? "notice"}${stopped ? ", prevented continuation" : ""}`)
        : [];
    }

    case SYSTEM_SUBTYPE.FILES_PERSISTED: {
      const failed = Option.getOrUndefined(readFilesPersisted(message))?.failed.length ?? 0;

      return failed > 0 ? noted(`${subtype}: ${failed} failed`) : [];
    }

    case SYSTEM_SUBTYPE.SESSION_WRITES_LOST:
      return Option.match(readSessionWritesLost(message), {
        onSome: ({ error_code, lost }) => noted(`${subtype}: ${error_code}, ${lost.join(", ")}`),
        onNone: () => noted(subtype),
      });
    default:
      return [];
  }
}

function systemMoments(
  subtype: string | undefined,
  message: WireValue,
  held: NativeHeld,
): readonly NativeMoment[] {
  switch (subtype) {
    case SYSTEM_SUBTYPE.INIT:
      return [
        ...Option.match(readInit(message), {
          onSome: ({ session_id }): readonly NativeMoment[] => [
            { kind: NATIVE_MOMENT.SESSION, sessionId: session_id },
          ],
          onNone: () => [],
        }),
        { kind: NATIVE_MOMENT.ACTIVE },
      ];
    case SYSTEM_SUBTYPE.COMPACT_BOUNDARY: {
      const tokensBefore = Option.getOrUndefined(readCompactBoundary(message))?.compact_metadata
        ?.pre_tokens;

      return [{ kind: NATIVE_MOMENT.COMPACTED, notice: { tokensBefore: tokensBefore ?? null } }];
    }

    case SYSTEM_SUBTYPE.TASK_NOTIFICATION:
      return taskNotificationMoments(message, held);
    case SYSTEM_SUBTYPE.MIRROR_ERROR:
      return Option.match(readMirrorError(message), {
        onSome: ({ key }): readonly NativeMoment[] => [
          { kind: NATIVE_MOMENT.TRANSCRIPT_BROKEN, sessionId: key.sessionId },
        ],
        onNone: () => [],
      });
    case SYSTEM_SUBTYPE.MODEL_REFUSAL_NO_FALLBACK:
      return refusalMoments(message);
    case SYSTEM_SUBTYPE.STATUS:
      return statusMoments(message);
    case SYSTEM_SUBTYPE.MODEL_REFUSAL_FALLBACK:
    case SYSTEM_SUBTYPE.PLUGIN_INSTALL:
    case SYSTEM_SUBTYPE.HOOK_RESPONSE:
    case SYSTEM_SUBTYPE.INFORMATIONAL:
    case SYSTEM_SUBTYPE.FILES_PERSISTED:
    case SYSTEM_SUBTYPE.SESSION_WRITES_LOST:
      return failureNoticeMoments(subtype, message);
    default:
      return subtype !== undefined && PASSED_OVER.has(subtype)
        ? []
        : noted(`an unread system message: ${subtype ?? "no subtype"}`);
  }
}

export function claudeCodeMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const own = runnerMoments(message);

  if (Option.isSome(own)) return withSessionLost(own.value);
  const envelope = readEnvelope(message);

  if (Option.isNone(envelope)) return [];
  const { type, subtype, parent_tool_use_id } = envelope.value;

  if (parent_tool_use_id !== undefined && parent_tool_use_id !== null) return [];

  switch (type) {
    case SDK_MESSAGE.SYSTEM:
      return systemMoments(subtype, message, held);
    case SDK_MESSAGE.ASSISTANT:
      return assistantMoments(message);
    case SDK_MESSAGE.USER:
      return userMoments(message, held);
    case SDK_MESSAGE.STREAM_EVENT:
      return streamMoments(message);
    case SDK_MESSAGE.RESULT:
      return withSessionLost(resultMoments(message));
    case SDK_MESSAGE.RATE_LIMIT:
      return rateLimitMoments(message);
    default:
      return [];
  }
}
