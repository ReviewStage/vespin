/**
 * gemini-moments.ts -- Gemini's messages, as its runner posts them, read as the moments of a native run: `agy`'s ACP `session/update` notifications, and the runner's own word of the session it opened and of each prompt's answer.
 *
 * The runner posts each `session/update` `agy acp` writes as it wrote it
 * (`@repo/agent-runner`'s `GeminiNotification`), beside its own events
 * (`runner-moments.ts`) and two of Gemini's own (`GEMINI_EVENT`): the
 * session it opened, whose id is the one a relaunch resumes, and each
 * prompt's answer, why it stopped and its usage. `agy` streams its words
 * and its thoughts a chunk at a time, so each is a piece of the step's
 * words or reasoning, which the projection joins. A tool call starts as it
 * is first said and settles, its step closed, once an update says it
 * completed or failed; ACP says what kind of work each does (`kind`), so a
 * command, a read, a change to files, a deletion, and a move are stored
 * under `GEMINI_TOOL`'s names with the inputs the drawing reads; a call to
 * our own MCP server, which `agy` names `mcp_<server>_<tool>`, under our
 * tool's name, its answer read as the JSON that tool answers; one to an
 * integration's server as that integration's call (`storedServerCall`); and
 * any other as `geminiTool`, naming `agy`'s tool. `agy` adds a
 * `toolSummary` to every MCP call's arguments, which is left out. The
 * turn's plan is a to-do list, said as a call of its own each time `agy`
 * says it. Each prompt's usage meters the turn, and each model call's
 * `usage_update` says the context it read, which the ring reads. A refusal
 * fails the model turn; a prompt cut short at the model's output or its
 * request limit fails it with why. A prompt that ran says the key pays,
 * which lifts a quota marked on it before. A launch that ends failed on
 * Google's quota or rate refusal (a 429, `RESOURCE_EXHAUSTED`) is the key's
 * limit, so the turn goes on with the account's next key, or fails with the
 * usage-limit notice where there is none; one that ends on Google's refusal
 * of the key itself is the key refused, so it reads as a key to replace;
 * one on the member's Google AI plan that `agy` could not sign in on, as
 * its runner words it, is the plan refused, so the next launch turns to the
 * key or asks for a new sign-in. A
 * compaction prompt's answer, which the runner marks `compact`, says the
 * conversation was compacted. A call still running as the turn ends,
 * as one whose permission was refused, which ends `agy`'s whole turn, is
 * settled as unanswered. `agy`'s word of its commands, its modes, its
 * config, and its session's title is read on purpose as nothing, as is a
 * replayed message of the member's, which the record holds already. Each
 * shape is read with a schema of the fields this reads alone, so a field
 * `agy` adds changes nothing here, and a message no schema fits is no
 * moment.
 */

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
  GEMINI_TOOL,
  RENAMED_TOOL,
  storedToolName,
  WORKSPACE_MCP_SERVER_NAMES,
} from "@repo/features/agent-tools";
import type { RunUsage, ToolCallSettlement } from "@repo/features/turn-run";
import { isRecord, type UnparsedWireValue, type WireValue, WireValueSchema } from "@repo/wire";
import { Option, Schema } from "effect";
import { storedServerCall } from "../../integrations/connection-tools.js";
import {
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
  type PlanStatus,
} from "./native-moments.js";
import {
  blocksAnswer,
  FAILURE_CHARS,
  runnerMoments,
  toolAnswerSettlement,
  workspaceAnswerText,
} from "./runner-moments.js";

/** The session updates read here, as ACP spells them; `agy`'s others (its commands, modes, config, and title) are nothing on purpose. */
const UPDATE = {
  AGENT_MESSAGE_CHUNK: "agent_message_chunk",
  AGENT_THOUGHT_CHUNK: "agent_thought_chunk",
  TOOL_CALL: "tool_call",
  TOOL_CALL_UPDATE: "tool_call_update",
  PLAN: "plan",
  USAGE_UPDATE: "usage_update",
} as const;

/** A tool call's statuses that say it answered, and whether it failed. */
const CALL_ENDED: ReadonlyMap<string, boolean> = new Map([
  ["completed", false],
  ["failed", true],
]);

/** ACP's kinds of tool call that `GEMINI_TOOL` stores under names of their own. */
const KIND_TOOL: ReadonlyMap<string, string> = new Map([
  ["execute", GEMINI_TOOL.COMMAND],
  ["read", GEMINI_TOOL.READ],
  ["edit", GEMINI_TOOL.EDIT],
  ["delete", GEMINI_TOOL.DELETE],
  ["move", GEMINI_TOOL.MOVE],
]);

/**
 * A prompt's stop reasons that fail the model turn, with what its failure
 * says, as ACP spells them; `end_turn` and `cancelled` end it as asked, and
 * `refusal` is the model's refusal.
 */
const STOP_FAILED: ReadonlyMap<string, string> = new Map([
  ["max_tokens", "Gemini stopped at the model's output limit."],
  ["max_turn_requests", "Gemini stopped at its limit of model requests for one turn."],
]);

/** The stop reason that says the model refused. */
const STOP_REFUSAL = "refusal";

/** The stop reasons that say the model ran to an end of its own, which a compaction prompt ends with once it compacted. */
const STOP_DONE: ReadonlySet<string> = new Set(["end_turn"]);

/**
 * What a launch's failure says where Google refused the key, by what the
 * refusal means for the key: its quota or rate spent, which the next key
 * may pay past, or the key itself refused, which only a new key mends.
 * Read from `agy`'s error as the runner ends with it, which carries the
 * Gemini API's own: the Go SDK `agy` is built on words a refusal
 * `Error 429, Message: …, Status: RESOURCE_EXHAUSTED`, and the API answers
 * a key it does not take `400 INVALID_ARGUMENT` with the reason
 * `API_KEY_INVALID` ("API key not valid"). Note that these are read from
 * Google's documentation of the Gemini API's errors, not yet from `agy`
 * on a real key (STAG-7965 deferred its 429s), so each is matched as a
 * word the error holds anywhere, whatever wraps it.
 */
const KEY_REFUSALS: ReadonlyArray<{ readonly said: RegExp; readonly status: PlanStatus }> = [
  {
    said: /RESOURCE_EXHAUSTED|\bError 429\b|"code":\s*429\b|exceeded your current quota/i,
    status: PLAN_STATUS.LIMIT_REACHED,
  },
  { said: /API_KEY_INVALID|API key not valid|API key expired/i, status: PLAN_STATUS.INVALID },
];

/** What leads the name `agy` gives an MCP server's tool, before `<server>_<tool>`. */
const MCP_TOOL_PREFIX = "mcp_";

/** The argument `agy` adds to every MCP tool's, which no server takes. */
const TOOL_SUMMARY = "toolSummary";

/** Our own tools by their names, which a call `agy` made to our MCP server is stored under (`storedToolName`). */
const WORKSPACE_TOOLS: ReadonlySet<string> = new Set(Object.values(AGENT_TOOL));

/** What a call still running as its turn ends is answered with. */
const UNANSWERED = "Gemini ended the turn before this call answered.";

/** The exit code a failed command `agy` gave none for is drawn with. */
const FAILED_EXIT_CODE = 1;

/** What a failed call with no words of its own is answered with. */
const CALL_FAILED = "The call failed.";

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

/** A call as the transcript stores it: the name, the input, and our own tool's name where the call is to our MCP server. */
interface StoredCall {
  readonly name: string;
  readonly input: UnparsedWireValue;
  readonly workspaceTool?: string;
}

/** An MCP call's arguments without the summary `agy` adds to them. */
function mcpArguments(input: WireValue | undefined): WireValue {
  if (input === undefined || !isRecord(input)) return input ?? {};

  return Object.fromEntries(Object.entries(input).filter(([key]) => key !== TOOL_SUMMARY));
}

/**
 * A call to an MCP server, as `agy` names it (`mcp_<server>_<tool>`): our
 * tool's stored name for our own server; an integration's call for an
 * integration's, its server read at each `_` in turn since a server's name
 * may hold one; none for any other.
 */
function storedMcpCall(callId: string, name: string, input: WireValue): StoredCall | undefined {
  if (!name.startsWith(MCP_TOOL_PREFIX)) return undefined;
  const rest = name.slice(MCP_TOOL_PREFIX.length);

  for (const server of WORKSPACE_MCP_SERVER_NAMES) {
    const prefix = `${server}_`;

    if (rest.startsWith(prefix)) {
      const workspaceTool = rest.slice(prefix.length);

      return { name: storedToolName(workspaceTool), input, workspaceTool };
    }
  }

  for (let at = rest.indexOf("_"); at > 0; at = rest.indexOf("_", at + 1)) {
    const stored = storedServerCall(rest.slice(0, at), rest.slice(at + 1), input, callId);

    if (stored !== undefined) return stored;
  }

  return undefined;
}

/** A call the projection holds, by the name it is stored under: our own tool's where that names one of ours. */
function heldCall(name: string): StoredCall {
  const workspaceTool = RENAMED_TOOL.get(name) ?? (WORKSPACE_TOOLS.has(name) ? name : undefined);

  return workspaceTool === undefined
    ? { name, input: undefined }
    : { name, input: undefined, workspaceTool };
}

/** The first path a call names. */
function pathOf(call: ToolCall): string | undefined {
  return call.locations?.[0]?.path;
}

/** The diffs a call's content carries, as the drawing reads an edit's. */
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

/** A call as it is stored: an MCP call as `storedMcpCall` names it, a kind `GEMINI_TOOL` names under its name, and any other as `geminiTool` naming `agy`'s tool. */
function storedCall(call: ToolCall): StoredCall {
  const name = call.name ?? call.title ?? "";
  const mcp = storedMcpCall(call.toolCallId, name, mcpArguments(call.rawInput));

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

/** The blocks of a call's content, as the model read them. */
function contentBlocks(call: ToolCall): readonly WireValue[] {
  return (call.content ?? []).flatMap((block) =>
    Option.match(readContentBlock(block), { onSome: ({ content }) => [content], onNone: () => [] }),
  );
}

/**
 * A call's answer as the transcript settles it: our own tool's as the JSON
 * its first text block holds (`workspaceAnswerText`); a command's as its
 * output and exit code, which the drawing reads as the terminal's; any
 * other's as the words its content's text blocks join to, with the pictures
 * among them its runner kept; failed where `agy` says so.
 */
function settlementOf(stored: StoredCall, call: ToolCall, failed: boolean): ToolCallSettlement {
  if (stored.workspaceTool !== undefined) {
    return toolAnswerSettlement(
      {
        workspaceTool: true,
        name: stored.workspaceTool,
        text: workspaceAnswerText(contentBlocks(call)),
      },
      failed,
    );
  }

  const command = Option.getOrUndefined(readCommandOutput(call.rawOutput));

  if (command !== undefined) {
    const { output } = command;
    const text = failed && output === "" ? CALL_FAILED : output;
    // Note that a command that failed with no code of its own reads as failed, never as the pass a missing code draws as.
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

/** A tool call said: started where it is first said, and settled, its step closed, once it answered. */
function toolCallMoments(update: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const read = readToolCall(update);

  if (Option.isNone(read)) return [];
  const call = read.value;
  const ended = CALL_ENDED.get(call.status ?? "");
  const heldName = held.callName(call.toolCallId);

  // Note that an update names the call's id alone, so a call already held is read by the name it is stored under, and one first said there from what it carries.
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

/** The turn's plan, as a to-do list said whole, under a call of its own named for the event that said it. */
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

/** A chunk's words, where it carries a text block with any. */
function chunkText(update: WireValue): string | undefined {
  const read = Option.getOrUndefined(readChunk(update));

  return read?.content.type === "text" &&
    read.content.text !== undefined &&
    read.content.text !== ""
    ? read.content.text
    : undefined;
}

/** One `session/update` as the moments of the run, by its kind. */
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
    // Note that `used` is the whole context the call read and wrote, which the ring reads as its input.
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

/**
 * A prompt's usage as the meter reads it. Note that `agy` counts the
 * cache's reads apart from the input and the thoughts within the output,
 * where the record counts both within, so the reads are added back.
 */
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

/**
 * A prompt answered: what it cost, that the key paid for it where the model
 * ran, the conversation compacted where it was a compaction that ran to
 * its end, and how its model turn ended, refused or failed where its stop
 * reason says so.
 */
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

/**
 * What Google's refusal of the credential the launch ran on, where it ended
 * failed on one, says of it: the plan's sign-in `agy` could not use, as its
 * runner words a plan's launch that ends so
 * (`GEMINI_PLAN_SIGNED_OUT_DETAIL`), refused, so the next launch asks for a
 * new sign-in; else the key's, as `KEY_REFUSALS` reads it; none for any
 * other end.
 */
function keyRefusalOf(message: WireValue): PlanStatus | undefined {
  const detail = Option.getOrUndefined(readFailedEnd(message))?.detail;

  if (detail === undefined) return undefined;

  if (detail === GEMINI_PLAN_SIGNED_OUT_DETAIL) return PLAN_STATUS.INVALID;

  return KEY_REFUSALS.find(({ said }) => said.test(detail))?.status;
}

/** The runner's own moments, the key's standing ahead of the end where the launch ended on Google's refusal of it. */
function withKeyRefusal(
  message: WireValue,
  moments: readonly NativeMoment[],
): readonly NativeMoment[] {
  const status = keyRefusalOf(message);

  if (status === undefined) return moments;
  const at = moments.findIndex((moment) => moment.kind === NATIVE_MOMENT.ENDED);

  // Note that the standing goes ahead of the end, so the turn ends as the key's limit or refusal rather than as a model call failed.
  return at < 0
    ? moments
    : [...moments.slice(0, at), { kind: NATIVE_MOMENT.PLAN, status }, ...moments.slice(at)];
}

/** The calls still running as a turn ends, settled as unanswered, ahead of the end. */
function withOpenCallsSettled(moments: readonly NativeMoment[]): readonly NativeMoment[] {
  if (!moments.some((moment) => moment.kind === NATIVE_MOMENT.ENDED)) return moments;

  const settlement = toolAnswerSettlement(
    { workspaceTool: false, text: UNANSWERED, output: UNANSWERED },
    true,
  );

  return [{ kind: NATIVE_MOMENT.OPEN_CALLS_SETTLED, settlement }, ...moments];
}

/**
 * The moments, with the session's loss said ahead of the launch's end where
 * that end says `agy` no longer held the session it was to load
 * (`GEMINI_SESSION_LOST_DETAIL`), so the turn its first message opened goes
 * on in a fresh session handed the agent's steps so far.
 */
function withSessionLost(moments: readonly NativeMoment[]): readonly NativeMoment[] {
  const end = moments.findIndex(
    (moment) =>
      moment.kind === NATIVE_MOMENT.ENDED &&
      moment.detail?.includes(GEMINI_SESSION_LOST_DETAIL) === true,
  );

  if (end === -1) return moments;

  return [...moments.slice(0, end), { kind: NATIVE_MOMENT.SESSION_LOST }, ...moments.slice(end)];
}

/** The moments, after the session where it is another than the one held. */
function inSession(
  sessionId: string,
  held: NativeHeld,
  moments: readonly NativeMoment[],
): readonly NativeMoment[] {
  return sessionId === held.session
    ? moments
    : [{ kind: NATIVE_MOMENT.SESSION, sessionId }, ...moments];
}

/**
 * One message the runner posted, as the moments of the run: its own events
 * as every harness's are, the calls still running settled as a turn ends;
 * the session it opened; a prompt's answer; and `agy`'s updates by their
 * kind, each after the session where it names another than the one held.
 */
export function geminiMoments(message: WireValue, held: NativeHeld): readonly NativeMoment[] {
  const own = runnerMoments(message);

  if (Option.isSome(own)) {
    return withOpenCallsSettled(withSessionLost(withKeyRefusal(message, own.value)));
  }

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
