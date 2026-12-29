import { isGeminiWindow } from "@repo/agent-runner/agy-usage-windows";
import {
  GEMINI_EVENT,
  GEMINI_OFFLOADED_NOTES,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  RUNNER_END,
  RUNNER_EVENT,
  RUNNER_FAILURE,
} from "@repo/agent-runner/protocol";
import {
  GEMINI_TOOL,
  isGeminiWebTool,
  WORKSPACE_MCP_SERVER_NAMES,
} from "@repo/features/agent-tools";
import type { RunUsage } from "@repo/features/turn-run";
import { isRecord, type WireValue, WireValueSchema } from "@repo/wire";
import { DateTime, Duration, Option, Schema } from "effect";
import { storedServerCall } from "../../integrations/connection-tools.js";
import {
  type AcpDialect,
  type AcpStoredCall,
  type AcpToolCall,
  acpMoments,
  inSession,
} from "./acp-moments.js";
import {
  LIMIT_RESET,
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
} from "./native-moments.js";
import { FAILURE_CHARS, runnerMoments, withOpenCallsSettled } from "./runner-moments.js";

const STOP_FAILED: ReadonlyMap<string, string> = new Map([
  ["max_tokens", "Gemini stopped at the model's output limit."],
  ["max_turn_requests", "Gemini stopped at its limit of model requests for one turn."],
]);

const STOP_REFUSAL = "refusal";

const STOP_DONE: ReadonlySet<string> = new Set(["end_turn"]);

const QUOTA_DAY_ZONE = DateTime.zoneMakeNamedUnsafe("America/Los_Angeles");

const ROLLING_LIMIT = Duration.minutes(10);

const FULL_PERCENT = 100;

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
    said: /verification required|verify your account to continue/i,
    refusal: { status: PLAN_STATUS.INVALID },
  },
  {
    said: /API_KEY_INVALID|API key not valid|API key expired/i,
    refusal: { status: PLAN_STATUS.INVALID },
  },
];

const LIMITED =
  /RESOURCE_EXHAUSTED|quota_exceeded|rate_limit_exceeded|too_many_requests|\b(?:Error|HTTP|code|status)\W{0,3}429\b|exceeded your current quota|usage limit reached|individual quota reached/i;

const DAILY = /quota_exceeded|per\s*day|PerDay|daily/i;

const RETRY_DELAY = /retryDelay\W{0,4}(\d+(?:\.\d+)?)s/;

const RESETS_IN = /\bresets in (?=\d)(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i;

const MODEL_REFUSED = new RegExp(
  `^${RUNNER_END.FAILED} agy (?:offers no model |refused the model \\S+: Model "[^"]+" is not available)`,
);

const MCP_TOOL_PREFIX = "mcp_";

const CALL_MCP_TOOL = "call_mcp_tool";

const TOOL_SUMMARY = "toolSummary";

const UNANSWERED = "Gemini ended the turn before this call answered.";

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

const readModels = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal(GEMINI_EVENT.MODELS),
    models: Schema.NonEmptyArray(Schema.String),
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

const readUsage = Schema.decodeUnknownOption(
  Schema.Struct({
    inputTokens: Schema.Number,
    outputTokens: Schema.Number,
    cachedReadTokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    cachedWriteTokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
    thoughtTokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  }),
);

function mcpArguments(input: WireValue | undefined): WireValue {
  if (input === undefined || !isRecord(input)) return input ?? {};

  return Object.fromEntries(Object.entries(input).filter(([key]) => key !== TOOL_SUMMARY));
}

function storedMcpCall(callId: string, name: string, input: WireValue): AcpStoredCall | undefined {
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

function lazyMcpCall(call: AcpToolCall): AcpStoredCall | undefined {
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

const AGY_DIALECT: AcpDialect = {
  tools: GEMINI_TOOL,
  keepsName: isGeminiWebTool,
  mcpCall: (call) =>
    lazyMcpCall(call) ??
    storedMcpCall(call.toolCallId, call.name ?? call.title ?? "", mcpArguments(call.rawInput)),
  commandLine: (call) => Option.getOrUndefined(readCommandInput(call.rawInput))?.CommandLine,
  commandOutput: (call) =>
    Option.getOrUndefined(
      Option.map(readCommandOutput(call.rawOutput), ({ output, exit_code: exitCode }) => ({
        output,
        exitCode,
      })),
    ),
  workspaceAnswer: (text) => text.replace(GEMINI_OFFLOADED_NOTES, ""),
};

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

function statedResetOf(detail: string): Duration.Duration | undefined {
  const [days, hours, minutes, seconds] = (RESETS_IN.exec(detail) ?? [])
    .slice(1)
    .map((part) => Number(part ?? 0));

  const after = Duration.fromInputUnsafe({
    days: days ?? 0,
    hours: hours ?? 0,
    minutes: minutes ?? 0,
    seconds: seconds ?? 0,
  });

  return Duration.isZero(after) ? undefined : after;
}

function keyRefusalOf(message: WireValue): KeyRefusal | undefined {
  const detail = Option.getOrUndefined(readFailedEnd(message))?.detail;

  if (detail === undefined) return undefined;

  if (detail === GEMINI_PLAN_SIGNED_OUT_DETAIL) return { status: PLAN_STATUS.INVALID };

  const refused = KEY_REFUSALS.find(({ said }) => said.test(detail))?.refusal;

  if (refused !== undefined || !LIMITED.test(detail)) return refused;

  const stated = statedResetOf(detail);

  if (stated !== undefined) {
    return {
      status: PLAN_STATUS.LIMIT_REACHED,
      keyResets: { kind: LIMIT_RESET.STATED, after: stated },
    };
  }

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
      ? { ...moment, launchFailure: RUNNER_FAILURE.REFUSED, planExcludesModel: true }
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
  const offered = readModels(message);

  if (Option.isSome(offered)) {
    return [{ kind: NATIVE_MOMENT.PLAN_MODELS_READ, models: offered.value.models }];
  }

  const opened = readSessionOpened(message);

  if (Option.isSome(opened)) return inSession(opened.value.sessionId, held, []);
  const ended = readPromptEnded(message);

  if (Option.isSome(ended)) {
    const { sessionId, stopReason, usage, compact } = ended.value;

    return inSession(sessionId, held, promptEndedMoments(stopReason, usage, compact === true));
  }

  return acpMoments(message, held, AGY_DIALECT);
}
