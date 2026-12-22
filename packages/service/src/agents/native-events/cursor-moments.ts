import {
  CURSOR_KEY_REFUSED,
  CURSOR_MODEL_CALL,
  parseMcpToolName,
  RUNNER_END,
} from "@repo/agent-runner/protocol";
import {
  CURSOR_TOOL,
  claudeCodeWorkspaceTool,
  WORKSPACE_MCP_SERVER_NAMES,
} from "@repo/features/agent-tools";
import type { ToolCallSettlement } from "@repo/features/turn-run";
import { isRecord, type UnparsedWireValue, type WireValue, WireValueSchema } from "@repo/wire";
import { Option, Schema } from "effect";
import { storedServerCall } from "../../integrations/connection-tools.js";
import { CURSOR_PLAN_REQUIRED } from "../../providers/cursor-models.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import {
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
} from "./native-moments.js";
import {
  FAILURE_CHARS,
  PICTURE_STAND_IN,
  runnerMoments,
  toolAnswerSettlement,
  withOpenCallsSettled,
} from "./runner-moments.js";

const MESSAGE = {
  STATUS: "status",
  THINKING: "thinking",
  ASSISTANT: "assistant",
  TOOL_CALL: "tool_call",
  USAGE: "usage",
  SUMMARY: "summary",
  MODEL_CALL: CURSOR_MODEL_CALL,
} as const;

const RUN_FINISHED = "finished";

const RUN_ENDED: ReadonlyMap<string, boolean> = new Map([
  [RUN_FINISHED, false],
  ["cancelled", false],
  ["error", true],
  ["expired", true],
]);

const RUN_RUNNING = "RUNNING";

const KEY_REFUSED_LEAD = `${RUNNER_END.FAILED} ${CURSOR_KEY_REFUSED} `;

const PLAN_REQUIRED_LEAD = `${RUNNER_END.FAILED} [${CURSOR_PLAN_REQUIRED}] `;

const CALL_RUNNING = "running";

const SUMMARY_COMPLETED = "completed";

const SUMMARY_FAILED = "error";

const RESULT_ERROR = "error";

const MCP_CALL = "mcp";

const CUSTOM_TOOLS_SERVER = "custom-user-tools";

const TASK_ANSWER_KEYS = [
  "agentId",
  "isBackground",
  "durationMs",
  "resultSuffix",
  "backgroundReason",
] as const;

const CURSOR_TOOL_OF: ReadonlyMap<string, string> = new Map([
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

const UNANSWERED = "Cursor ended the turn before this call answered.";

const readMessage = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.String, agent_id: Schema.String }),
);

const readStatus = Schema.decodeUnknownOption(
  Schema.Struct({ status: Schema.String, message: Schema.optionalKey(Schema.String) }),
);

const readText = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.String }));

const readAssistant = Schema.decodeUnknownOption(
  Schema.Struct({
    message: Schema.Struct({
      content: Schema.Array(
        Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) }),
      ),
    }),
  }),
);

const readToolCall = Schema.decodeUnknownOption(
  Schema.Struct({
    call_id: Schema.String,
    name: Schema.String,
    status: Schema.String,
    args: Schema.optionalKey(WireValueSchema),
    result: Schema.optionalKey(WireValueSchema),
  }),
);

const readResult = Schema.decodeUnknownOption(
  Schema.Struct({
    status: Schema.String,
    value: Schema.optionalKey(WireValueSchema),
    error: Schema.optionalKey(WireValueSchema),
  }),
);

const readErrorMessage = Schema.decodeUnknownOption(Schema.Struct({ message: Schema.String }));

const readMcpArgs = Schema.decodeUnknownOption(
  Schema.Struct({
    providerIdentifier: Schema.String,
    toolName: Schema.String,
    args: Schema.optionalKey(WireValueSchema),
  }),
);

const readMcpAnswer = Schema.decodeUnknownOption(
  Schema.Struct({
    content: Schema.Array(
      Schema.Struct({ text: Schema.optionalKey(Schema.Struct({ text: Schema.String })) }),
    ),
    isError: Schema.optionalKey(Schema.Boolean),
  }),
);

const readUsage = Schema.decodeUnknownOption(
  Schema.Struct({
    usage: Schema.Struct({
      inputTokens: Schema.Number,
      outputTokens: Schema.Number,
      cacheReadTokens: Schema.Number,
      cacheWriteTokens: Schema.Number,
      reasoningTokens: Schema.optionalKey(Schema.Number),
    }),
  }),
);

interface StoredCall {
  readonly name: string;
  readonly input: UnparsedWireValue;
  readonly workspaceTool?: string;
}

function storedMcpCall(callId: string, args: WireValue | undefined): StoredCall {
  const mcp = readMcpArgs(args);

  if (Option.isNone(mcp)) return { name: CURSOR_TOOL.MCP, input: args };
  const { providerIdentifier, toolName } = mcp.value;
  const input = mcp.value.args ?? {};
  const named = providerIdentifier === CUSTOM_TOOLS_SERVER ? toolName : undefined;

  const workspaceTool =
    named === undefined
      ? WORKSPACE_MCP_SERVER_NAMES.has(providerIdentifier)
        ? toolName
        : undefined
      : claudeCodeWorkspaceTool(named);

  if (workspaceTool !== undefined) {
    return { name: workspaceTool, input, workspaceTool };
  }

  const parsed = named === undefined ? undefined : parseMcpToolName(named);
  const server = named === undefined ? providerIdentifier : parsed?.server;
  const tool = named === undefined ? toolName : parsed?.tool;

  const integration =
    server === undefined || tool === undefined
      ? undefined
      : storedServerCall(server, tool, input, callId);

  return integration ?? { name: CURSOR_TOOL.MCP, input: args };
}

function storedCall(callId: string, name: string, args: WireValue | undefined): StoredCall {
  if (name === MCP_CALL) return storedMcpCall(callId, args);

  return { name: CURSOR_TOOL_OF.get(name) ?? name, input: args };
}

function mcpAnswerText(value: WireValue | undefined, workspaceTool: boolean): string {
  const answer = readMcpAnswer(value);

  if (Option.isNone(answer)) return "";
  const texts = answer.value.content.map((block) => block.text?.text);

  if (workspaceTool) return texts.find((text) => text !== undefined) ?? "";

  return texts.map((text) => text ?? PICTURE_STAND_IN).join("\n");
}

function taskAnswer(value: WireValue | undefined): WireValue | undefined {
  if (value === undefined || !isRecord(value)) return value;

  return Object.fromEntries(
    TASK_ANSWER_KEYS.flatMap((key) => (value[key] === undefined ? [] : [[key, value[key]]])),
  );
}

function settlementOf(stored: StoredCall, result: WireValue | undefined): ToolCallSettlement {
  const read = readResult(result);
  const status = Option.getOrUndefined(read)?.status;
  const value = Option.getOrUndefined(read)?.value;

  if (status === RESULT_ERROR || Option.isNone(read)) {
    const error = Option.getOrUndefined(read)?.error;

    const words = Option.match(readErrorMessage(error), {
      onSome: ({ message }) => message,
      onNone: () => "The call failed.",
    });

    return toolAnswerSettlement({ workspaceTool: false, text: words, output: words }, true);
  }

  if (stored.workspaceTool !== undefined) {
    const failed = Option.getOrUndefined(readMcpAnswer(value))?.isError === true;

    return toolAnswerSettlement(
      { workspaceTool: true, name: stored.workspaceTool, text: mcpAnswerText(value, true) },
      failed,
    );
  }

  if (stored.name === CURSOR_TOOL.TASK) {
    return toolAnswerSettlement(
      { workspaceTool: false, text: "", output: taskAnswer(value) },
      false,
    );
  }

  const mcpAnswer = readMcpAnswer(value);

  if (Option.isSome(mcpAnswer)) {
    const text = mcpAnswerText(value, false);

    return toolAnswerSettlement(
      { workspaceTool: false, text, output: text },
      mcpAnswer.value.isError === true,
    );
  }

  return toolAnswerSettlement({ workspaceTool: false, text: "", output: value }, false);
}

function toolCallMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const read = readToolCall(message);

  if (Option.isNone(read)) return [];
  const { call_id: callId, name, status, args, result } = read.value;
  const stored = storedCall(callId, name, args);

  if (status === CALL_RUNNING) {
    return held.callName(callId) === undefined
      ? [{ kind: NATIVE_MOMENT.TOOL_STARTED, callId, name: stored.name, input: stored.input }]
      : [];
  }

  return [
    { kind: NATIVE_MOMENT.TOOL_STARTED, callId, name: stored.name, input: stored.input },
    {
      kind: NATIVE_MOMENT.TOOL_SETTLED,
      callId,
      settlement: settlementOf(stored, result),
      input: stored.input,
    },
    { kind: NATIVE_MOMENT.STEP_CLOSED },
  ];
}

function statusMoments(message: WireValue): readonly NativeMoment[] {
  const read = readStatus(message);

  if (Option.isNone(read)) return [];
  const { status } = read.value;

  if (status === RUN_RUNNING) return [{ kind: NATIVE_MOMENT.ACTIVE }];
  const failed = RUN_ENDED.get(status.toLowerCase());

  if (failed === undefined) return [];

  if (!failed) {
    return status.toLowerCase() === RUN_FINISHED
      ? [{ kind: NATIVE_MOMENT.RESULT }, { kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.VERIFIED }]
      : [{ kind: NATIVE_MOMENT.RESULT }];
  }

  return [
    {
      kind: NATIVE_MOMENT.RESULT,
      failure: (read.value.message ?? status).slice(0, FAILURE_CHARS),
    },
  ];
}

function usageMoments(message: WireValue): readonly NativeMoment[] {
  return Option.match(readUsage(message), {
    onSome: ({ usage }): readonly NativeMoment[] => [
      {
        kind: NATIVE_MOMENT.USAGE,
        usage: {
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cachedInputTokens: usage.cacheReadTokens,
          reasoningTokens: usage.reasoningTokens ?? 0,
          cacheWriteTokens: usage.cacheWriteTokens,
        },
      },
    ],
    onNone: () => [],
  });
}

function modelCallMoments(message: WireValue): readonly NativeMoment[] {
  return Option.match(readUsage(message), {
    onSome: ({ usage }): readonly NativeMoment[] => [
      {
        kind: NATIVE_MOMENT.CONTEXT,
        usage: {
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cachedInputTokens: usage.cacheReadTokens,
          cacheWriteTokens: usage.cacheWriteTokens,
        },
      },
    ],
    onNone: () => [],
  });
}

function summaryMoments(message: WireValue): readonly NativeMoment[] {
  const read = readStatus(message);

  if (Option.isNone(read)) return [];

  switch (read.value.status) {
    case SUMMARY_COMPLETED:
      return [{ kind: NATIVE_MOMENT.COMPACTED, notice: { tokensBefore: null } }];
    case SUMMARY_FAILED:
      return [
        {
          kind: NATIVE_MOMENT.COMPACTION_FAILED,
          detail: "Cursor could not summarize the conversation",
        },
      ];
    default:
      return [{ kind: NATIVE_MOMENT.ACTIVE }];
  }
}

function messageMoments(
  type: string,
  message: WireValue,
  held: NativeHeld,
): readonly NativeMoment[] {
  switch (type) {
    case MESSAGE.STATUS:
      return statusMoments(message);
    case MESSAGE.THINKING:
      return Option.match(readText(message), {
        onSome: ({ text }): readonly NativeMoment[] =>
          text.length === 0 ? [] : [{ kind: NATIVE_MOMENT.REASONING_DELTA, text }],
        onNone: () => [],
      });
    case MESSAGE.ASSISTANT:
      return Option.match(readAssistant(message), {
        onSome: ({ message: said }): readonly NativeMoment[] =>
          said.content.flatMap((block) =>
            block.type === "text" && block.text !== undefined && block.text.length > 0
              ? [{ kind: NATIVE_MOMENT.TEXT_DELTA, text: block.text } as const]
              : [],
          ),
        onNone: () => [],
      });
    case MESSAGE.TOOL_CALL:
      return toolCallMoments(message, held);
    case MESSAGE.USAGE:
      return usageMoments(message);
    case MESSAGE.MODEL_CALL:
      return modelCallMoments(message);
    case MESSAGE.SUMMARY:
      return summaryMoments(message);
    default:
      return [];
  }
}

function refusedMoments(moments: readonly NativeMoment[]): readonly NativeMoment[] {
  return moments.flatMap((moment): readonly NativeMoment[] => {
    if (moment.kind !== NATIVE_MOMENT.ENDED) return [moment];

    if (moment.detail?.startsWith(PLAN_REQUIRED_LEAD) === true) {
      return [
        { kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.INELIGIBLE },
        { ...moment, refusal: CODER_REFUSAL.CURSOR_PLAN_REQUIRED },
      ];
    }

    if (moment.detail?.startsWith(KEY_REFUSED_LEAD) === true) {
      return [
        { kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.INVALID },
        {
          ...moment,
          detail: `${RUNNER_END.FAILED} ${moment.detail.slice(KEY_REFUSED_LEAD.length)}`,
        },
      ];
    }

    return [moment];
  });
}

export function cursorMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const own = runnerMoments(message);

  if (Option.isSome(own)) return withOpenCallsSettled(refusedMoments(own.value), UNANSWERED);
  const read = readMessage(message);

  if (Option.isNone(read)) return [];
  const { type, agent_id: session } = read.value;
  const moments = messageMoments(type, message, held);

  return session === held.session
    ? moments
    : [{ kind: NATIVE_MOMENT.SESSION, sessionId: session }, ...moments];
}
