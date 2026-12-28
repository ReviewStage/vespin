import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Option, Schema } from "effect";
import { AGY_FOLDER } from "./pins.js";
import { MCP_SERVER } from "./protocol.js";
import { writePrivately } from "./write-privately.js";

const EXCHANGES_FILE = `${AGY_FOLDER.IN_HOME}/vespin-fork-exchanges.json`;

const REPLY_TOOL = "chat_send";

const OWN_TOOL_PREFIX = `mcp_${MCP_SERVER}_`;

const CALL_COMPLETED = "completed";

const CALL_FAILED = "failed";

const ForkCallSchema = Schema.Struct({
  name: Schema.String,
  input: Schema.Json,
  completed: Schema.Boolean,
  failed: Schema.Boolean,
});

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
    status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

const decodeLazyInput = Schema.decodeUnknownOption(
  Schema.Struct({ ToolName: Schema.String, Arguments: Schema.optionalKey(Schema.Json) }),
);

const decodeFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Json));

const decodeSend = Schema.decodeUnknownOption(
  Schema.Struct({
    text: Schema.String,
    thread: Schema.optionalKey(Schema.String),
    thread_ts: Schema.optionalKey(Schema.String),
  }),
);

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
    completed: call.completed,
    failed: call.failed,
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
    completed: call.status === CALL_COMPLETED || held?.completed === true,
    failed: call.status === CALL_FAILED || held?.failed === true,
  });
}

function replyIn(thread: string, { name, input }: ForkCall): string | undefined {
  if (name !== REPLY_TOOL) return undefined;
  const send = Option.getOrUndefined(decodeSend(input));

  return (send?.thread ?? send?.thread_ts) === thread ? send?.text : undefined;
}

function listed(calls: readonly ForkCall[]): string {
  return calls.map(({ name, input }) => `- ${name} ${JSON.stringify(input)}`).join("\n");
}

function outcomeWords(finished: boolean, unsent: boolean): string {
  if (!finished) {
    return "a copy of you took this message and was cut off before it finished. Read the thread to see what was sent before you go on with it.";
  }

  return unsent
    ? "a copy of you took this message, but its reply failed to send. Read the thread, and answer it if it has no answer yet."
    : "a copy of you answered this message. It is answered: do not answer it again.";
}

export function exchangeWords(exchange: ForkExchange): string {
  const calls = exchange.calls.map(toolOf);
  const failed = calls.filter((call) => call.failed);
  const underWay = calls.filter((call) => !exchange.finished && !call.completed && !call.failed);
  const done = calls.filter((call) => !call.failed && !underWay.includes(call));

  const replies = done.flatMap((call) => replyIn(exchange.thread, call) ?? []);
  const others = done.filter((call) => replyIn(exchange.thread, call) === undefined);
  const sent = done.some(({ name }) => name === REPLY_TOOL);
  const unsent = replies.length === 0 && failed.some(({ name }) => name === REPLY_TOOL);
  const spoken = exchange.finished && !unsent && !sent ? exchange.said.trim() : "";

  return [
    `<parallel_answer thread="${exchange.thread}">`,
    `While you were at work on another thread, ${outcomeWords(exchange.finished, unsent)}`,
    [
      ...section("The message:", exchange.message),
      ...section("Your reply:", sent ? replies.join("\n\n") : spoken),
      ...section("What else you did:", listed(others)),
      ...section("What was still under way, and may have gone through:", listed(underWay)),
      ...section("What you tried that failed:", listed(failed)),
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

  writePrivately(path, JSON.stringify({ sessionId, exchanges }));
}
