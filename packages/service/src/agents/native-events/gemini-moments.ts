import {
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SESSION_UPDATE,
  RUNNER_END,
  RUNNER_EVENT,
} from "@repo/agent-runner/protocol";
import {
  AGENT_TOOL,
  ALIASED_TOOL,
  GEMINI_TOOL,
  RENAMED_TOOL,
  WORKSPACE_MCP_SERVER_NAMES,
} from "@repo/features/agent-tools";
import type { RunUsage, ToolCallSettlement } from "@repo/features/turn-run";
import { isRecord, type UnparsedWireValue, type WireValue, WireValueSchema } from "@repo/wire";
import { DateTime, Duration, Option, Schema } from "effect";
import { storedServerCall } from "../../integrations/connection-tools.js";
import {
  LIMIT_RESET,
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
} from "./native-moments.js";
import {
  blocksAnswer,
  FAILURE_CHARS,
  runnerMoments,
  toolAnswerSettlement,
  withOpenCallsSettled,
  workspaceAnswerText,
} from "./runner-moments.js";

const UPDATE = {
  AGENT_MESSAGE_CHUNK: "agent_message_chunk",
  AGENT_THOUGHT_CHUNK: "agent_thought_chunk",
  TOOL_CALL: "tool_call",
  TOOL_CALL_UPDATE: "tool_call_update",
  PLAN: "plan",
  USAGE_UPDATE: "usage_update",
} as const;

const CALL_ENDED: ReadonlyMap<string, boolean> = new Map([
  ["completed", false],
  ["failed", true],
]);

const KIND_TOOL: ReadonlyMap<string, string> = new Map([
  ["execute", GEMINI_TOOL.COMMAND],
  ["read", GEMINI_TOOL.READ],
  ["edit", GEMINI_TOOL.EDIT],
  ["delete", GEMINI_TOOL.DELETE],
  ["move", GEMINI_TOOL.MOVE],
]);

const STOP_FAILED: ReadonlyMap<string, string> = new Map([
  ["max_tokens", "Gemini stopped at the model's output limit."],
  ["max_turn_requests", "Gemini stopped at its limit of model requests for one turn."],
]);

const STOP_REFUSAL = "refusal";

const STOP_DONE: ReadonlySet<string> = new Set(["end_turn"]);

const QUOTA_DAY_ZONE = DateTime.zoneMakeNamedUnsafe("America/Los_Angeles");

const ROLLING_LIMIT = Duration.minutes(10);

const FULL_PERCENT = 100;

const GEMINI_GROUP = /gemini/i;

type KeyRefusal = Omit<Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.PLAN }>, "kind">;

const KEY_REFUSALS: ReadonlyArray<{ readonly said: RegExp; readonly refusal: KeyRefusal }> = [
  { said: /\blimit:\s*0\b/, refusal: { status: PLAN_STATUS.INELIGIBLE } },
  {
    said: /payment_required|\b(?:Error|HTTP|code|status)\W{0,3}402\b|credit balance is depleted/i,
    refusal: { status: PLAN_STATUS.LIMIT_REACHED },
  },
  {
    said: /PERMISSION_DENIED|\b(?:Error|HTTP|code|status)\W{0,3}403\b/i,
    refusal: { status: PLAN_STATUS.INVALID },
  },
  {
    said: /API_KEY_INVALID|API key not valid|API key expired/i,
    refusal: { status: PLAN_STATUS.INVALID },
  },
];

const LIMITED =
  /RESOURCE_EXHAUSTED|quota_exceeded|rate_limit_exceeded|too_many_requests|\b(?:Error|HTTP|code|status)\W{0,3}429\b|exceeded your current quota|usage limit reached/i;

const DAILY = /quota_exceeded|per\s*day|PerDay|daily/i;

const RETRY_DELAY = /retryDelay\W{0,4}(\d+(?:\.\d+)?)s/;

const MODEL_REFUSED = new RegExp(
  `^${RUNNER_END.FAILED} agy (?:offers no model |refused the model \\S+: Model "[^"]+" is not available)`,
);

const MCP_TOOL_PREFIX = "mcp_";

const CALL_MCP_TOOL = "call_mcp_tool";

const TOOL_SUMMARY = "toolSummary";

const WORKSPACE_TOOLS: ReadonlySet<string> = new Set(Object.values(AGENT_TOOL));

const UNANSWERED = "Gemini ended the turn before this call answered.";

const FAILED_EXIT_CODE = 1;

const CALL_FAILED = "The call failed.";

const OFFLOADED_NOTES = /(?:\n\[Resource offloaded to file:\/\/[^\n]*\])+$/;

const readNotification = Schema.decodeUnknownOption(
  Schema.Struct({
    method: Schema.Literal(GEMINI_SESSION_UPDATE),
    params: Schema.Struct({ sessionId: Schema.String, update: WireValueSchema }),
  }),
);

const readSessionOpened = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal(GEMINI_EVENT.SESSION), sessionId: Schema.String }),
);

const readPromptEnded = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal(GEMINI_EVENT.PROMPT_ENDED),
    sessionId: Schema.String,
    stopReason: Schema.String,
    usage: Schema.optionalKey(WireValueSchema),
    compact: Schema.optionalKey(Schema.Boolean),
  }),
);

const QuotaWindowSchema = Schema.Struct({
  usedPercent: Schema.Finite,
  windowMins: Schema.Int,
  model: Schema.optionalKey(Schema.String),
  resetsAt: Schema.optionalKey(Schema.Finite),
});

type QuotaWindow = typeof QuotaWindowSchema.Type;

const readQuota = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal(GEMINI_EVENT.QUOTA),
    windows: Schema.Array(WireValueSchema),
    failed: Schema.optionalKey(Schema.Boolean),
  }),
);

const readQuotaWindow = Schema.decodeUnknownOption(QuotaWindowSchema);

const readFailedEnd = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal(RUNNER_EVENT.END),
    reason: Schema.Literal(RUNNER_END.FAILED),
    detail: Schema.String,
  }),
);

const readKind = Schema.decodeUnknownOption(Schema.Struct({ sessionUpdate: Schema.String }));

const readChunk = Schema.decodeUnknownOption(
  Schema.Struct({
    content: Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) }),
  }),
);

const ToolCallSchema = Schema.Struct({
  toolCallId: Schema.String,
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  kind: Schema.optionalKey(Schema.NullOr(Schema.String)),
  title: Schema.optionalKey(Schema.NullOr(Schema.String)),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  rawInput: Schema.optionalKey(WireValueSchema),
  rawOutput: Schema.optionalKey(WireValueSchema),
  content: Schema.optionalKey(Schema.NullOr(Schema.Array(WireValueSchema))),
  locations: Schema.optionalKey(
    Schema.NullOr(Schema.Array(Schema.Struct({ path: Schema.String }))),
  ),
});

type ToolCall = typeof ToolCallSchema.Type;

const readToolCall = Schema.decodeUnknownOption(ToolCallSchema);

const readContentBlock = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("content"), content: WireValueSchema }),
);

const readDiffBlock = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("diff"),
    path: Schema.String,
    oldText: Schema.optionalKey(Schema.NullOr(Schema.String)),
    newText: Schema.String,
  }),
);

const readCommandOutput = Schema.decodeUnknownOption(
  Schema.Struct({ output: Schema.String, exit_code: Schema.optionalKey(Schema.Number) }),
);

const readCommandInput = Schema.decodeUnknownOption(Schema.Struct({ CommandLine: Schema.String }));

const readLazyMcpInput = Schema.decodeUnknownOption(
  Schema.Struct({
    ServerName: Schema.String,
    ToolName: Schema.String,
    Arguments: Schema.optionalKey(WireValueSchema),
  }),
);

const readPlan = Schema.decodeUnknownOption(
  Schema.Struct({
    entries: Schema.Array(Schema.Struct({ content: Schema.String, status: Schema.String })),
  }),
);

const readUsageUpdate = Schema.decodeUnknownOption(Schema.Struct({ used: Schema.Number }));

const readUsage = Schema.decodeUnknownOption(
  Schema.Struct({
    inputTokens: Schema.Number,
    outputTokens: Schema.Number,
    cachedReadTokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    cachedWriteTokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    thoughtTokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  }),
);

interface StoredCall {
  readonly name: string;
  readonly input: UnparsedWireValue;
  readonly workspaceTool?: string;
}

function mcpArguments(input: WireValue | undefined): WireValue {
  if (input === undefined || !isRecord(input)) return input ?? {};

  return Object.fromEntries(Object.entries(input).filter(([key]) => key !== TOOL_SUMMARY));
}

function storedMcpCall(callId: string, name: string, input: WireValue): StoredCall | undefined {
  if (!name.startsWith(MCP_TOOL_PREFIX)) return undefined;
  const rest = name.slice(MCP_TOOL_PREFIX.length);

  for (const server of WORKSPACE_MCP_SERVER_NAMES) {
    const prefix = `${server}_`;

    if (rest.startsWith(prefix)) {
      const workspaceTool = rest.slice(prefix.length);

      return { name: workspaceTool, input, workspaceTool };
    }
  }

  for (let at = rest.indexOf("_"); at > 0; at = rest.indexOf("_", at + 1)) {
    const stored = storedServerCall(rest.slice(0, at), rest.slice(at + 1), input, callId);

    if (stored !== undefined) return stored;
  }

  return undefined;
}

function heldCall(name: string): StoredCall {
  const workspaceTool =
    RENAMED_TOOL.get(name) ??
    ALIASED_TOOL.get(name) ??
    (WORKSPACE_TOOLS.has(name) ? name : undefined);

  return workspaceTool === undefined
    ? { name, input: undefined }
    : { name, input: undefined, workspaceTool };
}

function pathOf(call: ToolCall): string | undefined {
  return call.locations?.[0]?.path;
}

function diffsOf(call: ToolCall): readonly WireValue[] {
  return (call.content ?? []).flatMap((block) =>
    Option.match(readDiffBlock(block), {
      onSome: ({ path, oldText, newText }) => [
        { path, newText, ...(oldText === undefined || oldText === null ? undefined : { oldText }) },
      ],
      onNone: () => [],
    }),
  );
}

function lazyMcpCall(call: ToolCall): StoredCall | undefined {
  if ((call.name ?? call.title) !== CALL_MCP_TOOL) return undefined;
  const read = readLazyMcpInput(call.rawInput);

  if (Option.isNone(read)) return undefined;
  const { ServerName, ToolName, Arguments } = read.value;

  return storedMcpCall(
    call.toolCallId,
    `${MCP_TOOL_PREFIX}${ServerName}_${ToolName}`,
    mcpArguments(Arguments),
  );
}

function storedCall(call: ToolCall): StoredCall {
  const name = call.name ?? call.title ?? "";

  const mcp =
    lazyMcpCall(call) ?? storedMcpCall(call.toolCallId, name, mcpArguments(call.rawInput));

  if (mcp !== undefined) return mcp;
  const tool = KIND_TOOL.get(call.kind ?? "");
  const path = pathOf(call);

  switch (tool) {
    case GEMINI_TOOL.COMMAND: {
      const command = Option.match(readCommandInput(call.rawInput), {
        onSome: ({ CommandLine }) => CommandLine,
        onNone: () => call.title ?? "",
      });

      return { name: tool, input: { command } };
    }

    case GEMINI_TOOL.READ:
    case GEMINI_TOOL.DELETE:
    case GEMINI_TOOL.MOVE:
      return {
        name: tool,
        input: { ...(path === undefined ? undefined : { path }), title: call.title ?? "" },
      };
    case GEMINI_TOOL.EDIT:
      return { name: tool, input: { diffs: diffsOf(call) } };
    default:
      return {
        name: GEMINI_TOOL.TOOL,
        input: { name, ...(call.rawInput === undefined ? undefined : { input: call.rawInput }) },
      };
  }
}

function contentBlocks(call: ToolCall): readonly WireValue[] {
  return (call.content ?? []).flatMap((block) =>
    Option.match(readContentBlock(block), { onSome: ({ content }) => [content], onNone: () => [] }),
  );
}

function settlementOf(stored: StoredCall, call: ToolCall, failed: boolean): ToolCallSettlement {
  if (stored.workspaceTool !== undefined) {
    return toolAnswerSettlement(
      {
        workspaceTool: true,
        name: stored.workspaceTool,
        text: workspaceAnswerText(contentBlocks(call)).replace(OFFLOADED_NOTES, ""),
      },
      failed,
    );
  }

  const command = Option.getOrUndefined(readCommandOutput(call.rawOutput));

  if (command !== undefined) {
    const { output } = command;
    const text = failed && output === "" ? CALL_FAILED : output;
    const exitCode = command.exit_code ?? (failed ? FAILED_EXIT_CODE : undefined);

    return toolAnswerSettlement(
      {
        workspaceTool: false,
        text,
        output: exitCode === undefined ? text : { output: text, exitCode },
      },
      failed,
    );
  }

  const answer = blocksAnswer(contentBlocks(call));
  const text = failed && answer.text === "" ? CALL_FAILED : answer.text;

  return toolAnswerSettlement(
    { workspaceTool: false, text, output: text, pictures: answer.pictures },
    failed,
  );
}

function toolCallMoments(update: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const read = readToolCall(update);

  if (Option.isNone(read)) return [];
  const call = read.value;
  const ended = CALL_ENDED.get(call.status ?? "");
  const heldName = held.callName(call.toolCallId);

  const stored = heldName === undefined ? storedCall(call) : heldCall(heldName);

  const started: readonly NativeMoment[] =
    heldName !== undefined
      ? []
      : [
          {
            kind: NATIVE_MOMENT.TOOL_STARTED,
            callId: call.toolCallId,
            name: stored.name,
            input: stored.input,
          },
        ];

  if (ended === undefined) return started;

  return [
    ...started,
    {
      kind: NATIVE_MOMENT.TOOL_SETTLED,
      callId: call.toolCallId,
      settlement: settlementOf(stored, call, ended),
    },
    { kind: NATIVE_MOMENT.STEP_CLOSED },
  ];
}

function planMoments(update: WireValue, sequence: number): readonly NativeMoment[] {
  const read = readPlan(update);

  if (Option.isNone(read)) return [];
  const callId = `${GEMINI_TOOL.PLAN}:${sequence}`;

  const todos = read.value.entries.map(({ content, status }) => ({ content, status }));

  return [
    { kind: NATIVE_MOMENT.TOOL_STARTED, callId, name: GEMINI_TOOL.PLAN, input: { todos } },
    {
      kind: NATIVE_MOMENT.TOOL_SETTLED,
      callId,
      settlement: toolAnswerSettlement(
        { workspaceTool: false, text: "", output: undefined },
        false,
      ),
    },
    { kind: NATIVE_MOMENT.STEP_CLOSED },
  ];
}

function chunkText(update: WireValue): string | undefined {
  const read = Option.getOrUndefined(readChunk(update));

  return read?.content.type === "text" &&
    read.content.text !== undefined &&
    read.content.text !== ""
    ? read.content.text
    : undefined;
}

function updateMoments(update: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const kind = Option.getOrUndefined(readKind(update))?.sessionUpdate;

  switch (kind) {
    case UPDATE.AGENT_MESSAGE_CHUNK: {
      const text = chunkText(update);

      return text === undefined ? [] : [{ kind: NATIVE_MOMENT.TEXT_DELTA, text }];
    }

    case UPDATE.AGENT_THOUGHT_CHUNK: {
      const text = chunkText(update);

      return text === undefined ? [] : [{ kind: NATIVE_MOMENT.REASONING_DELTA, text }];
    }

    case UPDATE.TOOL_CALL:
    case UPDATE.TOOL_CALL_UPDATE:
      return toolCallMoments(update, held);
    case UPDATE.PLAN:
      return planMoments(update, held.sequence);
    case UPDATE.USAGE_UPDATE:
      return Option.match(readUsageUpdate(update), {
        onSome: ({ used }): readonly NativeMoment[] => [
          {
            kind: NATIVE_MOMENT.CONTEXT,
            usage: {
              inputTokens: used,
              outputTokens: 0,
              cachedInputTokens: 0,
              cacheWriteTokens: 0,
            },
          },
        ],
        onNone: () => [],
      });
    default:
      return [];
  }
}

function usageOf(value: WireValue | undefined): RunUsage | undefined {
  const usage = Option.getOrUndefined(readUsage(value));

  if (usage === undefined) return undefined;
  const cached = usage.cachedReadTokens ?? 0;

  return {
    inputTokens: usage.inputTokens + cached,
    outputTokens: usage.outputTokens,
    cachedInputTokens: cached,
    reasoningTokens: usage.thoughtTokens ?? 0,
    cacheWriteTokens: usage.cachedWriteTokens ?? 0,
  };
}

function promptEndedMoments(
  stopReason: string,
  value: WireValue | undefined,
  compact: boolean,
): readonly NativeMoment[] {
  const usage = usageOf(value);

  const metered: readonly NativeMoment[] =
    usage === undefined
      ? []
      : [
          { kind: NATIVE_MOMENT.USAGE, usage },
          { kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.VERIFIED },
        ];

  if (stopReason === STOP_REFUSAL) {
    return [
      ...metered,
      { kind: NATIVE_MOMENT.REFUSED, detail: "Gemini refused to answer." },
      { kind: NATIVE_MOMENT.RESULT },
    ];
  }

  const failure = STOP_FAILED.get(stopReason);

  const compacted: readonly NativeMoment[] =
    compact && STOP_DONE.has(stopReason)
      ? [{ kind: NATIVE_MOMENT.COMPACTED, notice: { tokensBefore: null } }]
      : [];

  return [
    ...metered,
    ...compacted,
    failure === undefined
      ? { kind: NATIVE_MOMENT.RESULT }
      : { kind: NATIVE_MOMENT.RESULT, failure: failure.slice(0, FAILURE_CHARS) },
  ];
}

function isGeminiWindow(window: QuotaWindow): boolean {
  return window.model === undefined || GEMINI_GROUP.test(window.model);
}

function quotaResetOf(windows: readonly QuotaWindow[]): number | undefined {
  const resets = windows.flatMap((window) =>
    window.usedPercent >= FULL_PERCENT && isGeminiWindow(window) && window.resetsAt !== undefined
      ? [window.resetsAt]
      : [],
  );

  return resets.length === 0 ? undefined : Math.max(...resets);
}

function quotaMoments(windows: readonly WireValue[], failed: boolean): readonly NativeMoment[] {
  const read = windows.flatMap((window) => Option.toArray(readQuotaWindow(window)));
  const resetsAt = failed ? quotaResetOf(read) : undefined;

  return [
    { kind: NATIVE_MOMENT.PLAN_USAGE_READ, windows: read },
    ...(resetsAt === undefined ? [] : [{ kind: NATIVE_MOMENT.QUOTA_RESET, resetsAt } as const]),
  ];
}

function keyRefusalOf(message: WireValue): KeyRefusal | undefined {
  const detail = Option.getOrUndefined(readFailedEnd(message))?.detail;

  if (detail === undefined) return undefined;

  if (detail === GEMINI_PLAN_SIGNED_OUT_DETAIL) return { status: PLAN_STATUS.INVALID };

  const refused = KEY_REFUSALS.find(({ said }) => said.test(detail))?.refusal;

  if (refused !== undefined || !LIMITED.test(detail)) return refused;

  const delay = RETRY_DELAY.exec(detail)?.[1];

  return {
    status: PLAN_STATUS.LIMIT_REACHED,
    keyResets: DAILY.test(detail)
      ? { kind: LIMIT_RESET.MIDNIGHT, timeZone: QUOTA_DAY_ZONE }
      : {
          kind: LIMIT_RESET.AFTER,
          after: delay === undefined ? ROLLING_LIMIT : Duration.seconds(Number(delay)),
        },
  };
}

function withKeyRefusal(
  message: WireValue,
  moments: readonly NativeMoment[],
): readonly NativeMoment[] {
  const refusal = keyRefusalOf(message);

  if (refusal === undefined) return moments;
  const at = moments.findIndex((moment) => moment.kind === NATIVE_MOMENT.ENDED);

  return at < 0
    ? moments
    : [...moments.slice(0, at), { kind: NATIVE_MOMENT.PLAN, ...refusal }, ...moments.slice(at)];
}

function withModelRefusal(moments: readonly NativeMoment[]): readonly NativeMoment[] {
  if (moments.some((moment) => moment.kind === NATIVE_MOMENT.PLAN)) return moments;

  return moments.map((moment) =>
    moment.kind === NATIVE_MOMENT.ENDED && MODEL_REFUSED.test(moment.detail ?? "")
      ? { ...moment, planExcludesModel: true }
      : moment,
  );
}

function withSessionLost(moments: readonly NativeMoment[]): readonly NativeMoment[] {
  const end = moments.findIndex(
    (moment) =>
      moment.kind === NATIVE_MOMENT.ENDED &&
      moment.detail?.includes(GEMINI_SESSION_LOST_DETAIL) === true,
  );

  if (end === -1) return moments;

  return [...moments.slice(0, end), { kind: NATIVE_MOMENT.SESSION_LOST }, ...moments.slice(end)];
}

function inSession(
  sessionId: string,
  held: NativeHeld,
  moments: readonly NativeMoment[],
): readonly NativeMoment[] {
  return sessionId === held.session
    ? moments
    : [{ kind: NATIVE_MOMENT.SESSION, sessionId }, ...moments];
}

export function geminiMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const own = runnerMoments(message);

  if (Option.isSome(own)) {
    return withOpenCallsSettled(
      withSessionLost(withModelRefusal(withKeyRefusal(message, own.value))),
      UNANSWERED,
    );
  }

  const quota = readQuota(message);

  if (Option.isSome(quota)) return quotaMoments(quota.value.windows, quota.value.failed === true);
  const opened = readSessionOpened(message);

  if (Option.isSome(opened)) return inSession(opened.value.sessionId, held, []);
  const ended = readPromptEnded(message);

  if (Option.isSome(ended)) {
    const { sessionId, stopReason, usage, compact } = ended.value;

    return inSession(sessionId, held, promptEndedMoments(stopReason, usage, compact === true));
  }

  return Option.match(readNotification(message), {
    onSome: ({ params }) => inSession(params.sessionId, held, updateMoments(params.update, held)),
    onNone: () => [],
  });
}
