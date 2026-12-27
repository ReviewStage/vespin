import { ACP_SESSION_UPDATE, ACP_UPDATE } from "@repo/agent-runner/protocol";
import { AGENT_TOOL, ALIASED_TOOL, RENAMED_TOOL } from "@repo/features/agent-tools";
import type { ToolCallSettlement } from "@repo/features/turn-run";
import { type UnparsedWireValue, type WireValue, WireValueSchema } from "@repo/wire";
import { Option, Schema } from "effect";
import { NATIVE_MOMENT, type NativeHeld, type NativeMoment } from "./native-moments.js";
import { blocksAnswer, toolAnswerSettlement, workspaceAnswerText } from "./runner-moments.js";

const TOOL_KIND = {
  EXECUTE: "execute",
  READ: "read",
  EDIT: "edit",
  DELETE: "delete",
  MOVE: "move",
} as const;

const CALL_ENDED: ReadonlyMap<string, boolean> = new Map([
  ["completed", false],
  ["failed", true],
]);

const WORKSPACE_TOOLS: ReadonlySet<string> = new Set(Object.values(AGENT_TOOL));

const FAILED_EXIT_CODE = 1;

const CALL_FAILED = "The call failed.";

const readNotification = Schema.decodeUnknownOption(
  Schema.Struct({
    method: Schema.Literal(ACP_SESSION_UPDATE),
    params: Schema.Struct({ sessionId: Schema.String, update: WireValueSchema }),
  }),
);

const readKind = Schema.decodeUnknownOption(Schema.Struct({ sessionUpdate: Schema.String }));

const readChunk = Schema.decodeUnknownOption(
  Schema.Struct({
    content: Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) }),
  }),
);

const AcpToolCallSchema = Schema.Struct({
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

export type AcpToolCall = typeof AcpToolCallSchema.Type;

const readToolCall = Schema.decodeUnknownOption(AcpToolCallSchema);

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

const readPlan = Schema.decodeUnknownOption(
  Schema.Struct({
    entries: Schema.Array(Schema.Struct({ content: Schema.String, status: Schema.String })),
  }),
);

const readUsageUpdate = Schema.decodeUnknownOption(Schema.Struct({ used: Schema.Number }));

export interface AcpStoredCall {
  readonly name: string;
  readonly input: UnparsedWireValue;
  readonly workspaceTool?: string;
}

export interface AcpDialect {
  readonly tools: Readonly<
    Record<"COMMAND" | "READ" | "EDIT" | "DELETE" | "MOVE" | "PLAN" | "TOOL", string>
  >;
  readonly summary: (call: AcpToolCall) => string | undefined;
  readonly mcpCall: (call: AcpToolCall) => AcpStoredCall | undefined;
  readonly commandLine: (call: AcpToolCall) => string | undefined;
  readonly commandOutput: (
    call: AcpToolCall,
  ) => { readonly output: string; readonly exitCode: number | undefined } | undefined;
  readonly workspaceAnswer: (text: string) => string;
}

function heldCall(name: string): AcpStoredCall {
  const workspaceTool =
    RENAMED_TOOL.get(name) ??
    ALIASED_TOOL.get(name) ??
    (WORKSPACE_TOOLS.has(name) ? name : undefined);

  return workspaceTool === undefined
    ? { name, input: undefined }
    : { name, input: undefined, workspaceTool };
}

function pathOf(call: AcpToolCall): string | undefined {
  return call.locations?.[0]?.path;
}

function diffsOf(call: AcpToolCall): readonly WireValue[] {
  return (call.content ?? []).flatMap((block) =>
    Option.match(readDiffBlock(block), {
      onSome: ({ path, oldText, newText }) => [
        { path, newText, ...(oldText === undefined || oldText === null ? undefined : { oldText }) },
      ],
      onNone: () => [],
    }),
  );
}

function storedCall(call: AcpToolCall, dialect: AcpDialect): AcpStoredCall {
  const mcp = dialect.mcpCall(call);

  if (mcp !== undefined) return mcp;
  const { tools } = dialect;
  const path = pathOf(call);

  const onPath = (name: string): AcpStoredCall => ({
    name,
    input: { ...(path === undefined ? undefined : { path }), title: call.title ?? "" },
  });

  switch (call.kind) {
    case TOOL_KIND.EXECUTE:
      return {
        name: tools.COMMAND,
        input: { command: dialect.commandLine(call) ?? call.title ?? "" },
      };
    case TOOL_KIND.READ:
      return onPath(tools.READ);
    case TOOL_KIND.DELETE:
      return onPath(tools.DELETE);
    case TOOL_KIND.MOVE:
      return onPath(tools.MOVE);
    case TOOL_KIND.EDIT:
      return { name: tools.EDIT, input: { diffs: diffsOf(call) } };
    default:
      return {
        name: tools.TOOL,
        input: {
          name: call.name ?? call.title ?? "",
          ...(call.rawInput === undefined ? undefined : { input: call.rawInput }),
        },
      };
  }
}

function contentBlocks(call: AcpToolCall): readonly WireValue[] {
  return (call.content ?? []).flatMap((block) =>
    Option.match(readContentBlock(block), { onSome: ({ content }) => [content], onNone: () => [] }),
  );
}

function settlementOf(
  stored: AcpStoredCall,
  call: AcpToolCall,
  failed: boolean,
  dialect: AcpDialect,
): ToolCallSettlement {
  if (stored.workspaceTool !== undefined) {
    return toolAnswerSettlement(
      {
        workspaceTool: true,
        name: stored.workspaceTool,
        text: dialect.workspaceAnswer(workspaceAnswerText(contentBlocks(call))),
      },
      failed,
    );
  }

  const command = dialect.commandOutput(call);

  if (command !== undefined) {
    const { output } = command;
    const text = failed && output === "" ? CALL_FAILED : output;
    const exitCode = command.exitCode ?? (failed ? FAILED_EXIT_CODE : undefined);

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

function toolCallMoments(
  update: WireValue,
  held: NativeHeld,
  dialect: AcpDialect,
): readonly NativeMoment[] {
  const read = readToolCall(update);

  if (Option.isNone(read)) return [];
  const call = read.value;
  const ended = CALL_ENDED.get(call.status ?? "");
  const heldName = held.callName(call.toolCallId);

  const stored = heldName === undefined ? storedCall(call, dialect) : heldCall(heldName);

  const summary = dialect.summary(call);

  const started: readonly NativeMoment[] =
    heldName !== undefined
      ? []
      : [
          {
            kind: NATIVE_MOMENT.TOOL_STARTED,
            callId: call.toolCallId,
            name: stored.name,
            input: stored.input,
            ...(summary === undefined ? undefined : { summary }),
          },
        ];

  if (ended === undefined) return started;

  return [
    ...started,
    {
      kind: NATIVE_MOMENT.TOOL_SETTLED,
      callId: call.toolCallId,
      settlement: settlementOf(stored, call, ended, dialect),
    },
    { kind: NATIVE_MOMENT.STEP_CLOSED },
  ];
}

function planMoments(update: WireValue, sequence: number, name: string): readonly NativeMoment[] {
  const read = readPlan(update);

  if (Option.isNone(read)) return [];
  const callId = `${name}:${sequence}`;

  const todos = read.value.entries.map(({ content, status }) => ({ content, status }));

  return [
    { kind: NATIVE_MOMENT.TOOL_STARTED, callId, name, input: { todos } },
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

function updateMoments(
  update: WireValue,
  held: NativeHeld,
  dialect: AcpDialect,
): readonly NativeMoment[] {
  const kind = Option.getOrUndefined(readKind(update))?.sessionUpdate;

  switch (kind) {
    case ACP_UPDATE.AGENT_MESSAGE_CHUNK: {
      const text = chunkText(update);

      return text === undefined ? [] : [{ kind: NATIVE_MOMENT.TEXT_DELTA, text }];
    }

    case ACP_UPDATE.AGENT_THOUGHT_CHUNK: {
      const text = chunkText(update);

      return text === undefined ? [] : [{ kind: NATIVE_MOMENT.REASONING_DELTA, text }];
    }

    case ACP_UPDATE.TOOL_CALL:
    case ACP_UPDATE.TOOL_CALL_UPDATE:
      return toolCallMoments(update, held, dialect);
    case ACP_UPDATE.PLAN:
      return planMoments(update, held.sequence, dialect.tools.PLAN);
    case ACP_UPDATE.USAGE_UPDATE:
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

export function inSession(
  sessionId: string,
  held: NativeHeld,
  moments: readonly NativeMoment[],
): readonly NativeMoment[] {
  return sessionId === held.session
    ? moments
    : [{ kind: NATIVE_MOMENT.SESSION, sessionId }, ...moments];
}

export function acpMoments(
  message: WireValue,
  held: NativeHeld,
  dialect: AcpDialect,
): readonly NativeMoment[] {
  return Option.match(readNotification(message), {
    onSome: ({ params }) =>
      inSession(params.sessionId, held, updateMoments(params.update, held, dialect)),
    onNone: () => [],
  });
}
