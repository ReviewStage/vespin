import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Option, Schema } from "effect";
import { AGY_FOLDER } from "./pins.js";
import { MCP_SERVER } from "./protocol.js";

const EXCHANGES_FILE = `${AGY_FOLDER.IN_HOME}/vespin-fork-exchanges.json`;

const REPLY_TOOL = "chat_send";

const OWN_TOOL_PREFIX = `mcp_${MCP_SERVER}_`;

const LIMIT = { REPLY_CHARS: 1_200, INPUT_CHARS: 200, ACTIONS: 8 } as const;

const ForkCallSchema = Schema.Struct({ name: Schema.String, input: Schema.Json });

export type ForkCall = typeof ForkCallSchema.Type;

const ForkExchangeSchema = Schema.Struct({
  thread: Schema.String,
  message: Schema.String,
  said: Schema.String,
  calls: Schema.Array(ForkCallSchema),
  finished: Schema.Boolean,
});

export type ForkExchange = typeof ForkExchangeSchema.Type;

const KeptSchema = Schema.Struct({
  sessionId: Schema.String,
  exchanges: Schema.Array(ForkExchangeSchema),
});

const decodeKept = Schema.decodeUnknownOption(Schema.fromJsonString(KeptSchema));

const decodeCall = Schema.decodeUnknownOption(
  Schema.Struct({
    toolCallId: Schema.String,
    name: Schema.optionalKey(Schema.NullOr(Schema.String)),
    title: Schema.optionalKey(Schema.NullOr(Schema.String)),
    rawInput: Schema.optionalKey(Schema.Json),
  }),
);

const decodeLazyInput = Schema.decodeUnknownOption(
  Schema.Struct({ ToolName: Schema.String, Arguments: Schema.optionalKey(Schema.Json) }),
);

const decodeFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Json));

const decodeReply = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.String }));

function cut(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
}

function withoutSummary(input: Schema.Json): Schema.Json {
  return Option.match(decodeFields(input), {
    onNone: () => input,
    onSome: (fields) =>
      Object.fromEntries(Object.entries(fields).filter(([name]) => name !== "toolSummary")),
  });
}

function toolOf(call: ForkCall): ForkCall {
  const lazy = Option.getOrUndefined(decodeLazyInput(call.input));
  const name = lazy?.ToolName ?? call.name;

  return {
    name: name.startsWith(OWN_TOOL_PREFIX) ? name.slice(OWN_TOOL_PREFIX.length) : name,
    input: withoutSummary(lazy === undefined ? call.input : (lazy.Arguments ?? {})),
  };
}

function section(title: string, body: string): readonly string[] {
  return body === "" ? [] : [`${title}\n${body}`];
}

export function noteForkCall(calls: Map<string, ForkCall>, update: Schema.Json): void {
  const call = Option.getOrUndefined(decodeCall(update));

  if (call === undefined) return;
  const held = calls.get(call.toolCallId);

  calls.set(call.toolCallId, {
    name: call.name ?? held?.name ?? call.title ?? "tool",
    input: call.rawInput ?? held?.input ?? {},
  });
}

export function exchangeWords(exchange: ForkExchange): string {
  const calls = exchange.calls.map(toolOf);

  const replies = calls.flatMap(({ name, input }) =>
    name === REPLY_TOOL
      ? Option.match(decodeReply(input), { onNone: () => [], onSome: ({ text }) => [text] })
      : [],
  );

  const actions = calls.filter(({ name }) => name !== REPLY_TOOL);

  const listed = actions
    .slice(0, LIMIT.ACTIONS)
    .map(({ name, input }) => `- ${name} ${cut(JSON.stringify(input), LIMIT.INPUT_CHARS)}`);

  const unlisted = actions.length - listed.length;

  return [
    `<parallel_answer thread="${exchange.thread}">`,
    exchange.finished
      ? "While you were at work on another thread, a copy of you answered this message. It is answered: do not answer it again."
      : "While you were at work on another thread, a copy of you took this message and was cut off before it finished. Read the thread to see what was sent before you go on with it.",
    [
      ...section("The message:", exchange.message),
      ...section(
        "Your reply:",
        cut(replies.length > 0 ? replies.join("\n\n") : exchange.said.trim(), LIMIT.REPLY_CHARS),
      ),
      ...section(
        "What else you did:",
        [...listed, ...(unlisted > 0 ? [`- and ${unlisted} more calls`] : [])].join("\n"),
      ),
    ].join("\n\n"),
    "</parallel_answer>",
  ].join("\n");
}

export function readForkExchanges(home: string, sessionId: string): readonly ForkExchange[] {
  let text: string;

  try {
    text = readFileSync(join(home, EXCHANGES_FILE), "utf8");
  } catch {
    return [];
  }

  const kept = Option.getOrUndefined(decodeKept(text));

  return kept?.sessionId === sessionId ? kept.exchanges : [];
}

export function writeForkExchanges(
  home: string,
  sessionId: string,
  exchanges: readonly ForkExchange[],
): void {
  const path = join(home, EXCHANGES_FILE);

  if (exchanges.length === 0) {
    rmSync(path, { force: true });

    return;
  }

  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify({ sessionId, exchanges }), { mode: 0o600 });
}
