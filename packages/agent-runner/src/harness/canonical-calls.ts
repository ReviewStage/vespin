import {
  isRecord,
  isWireArray,
  isWireString,
  type WireValue,
  WORKSPACE_MCP_SERVER_NAMES,
} from "@repo/wire";
import {
  CANONICAL_CALLS_KEY,
  CANONICAL_TOOL,
  type CanonicalCalls,
  type CanonicalTool,
  type CanonicalToolCall,
} from "@repo/wire/ui-messages";
import { drawnCall } from "../native-tool-calls.js";
import {
  ACP_SESSION_UPDATE,
  ACP_UPDATE,
  CLAUDE_CODE_TOOL,
  CLAUDE_CODE_UNRECORDED_TOOL,
  CODEX_TOOL,
  CURSOR_TASK_ANSWER_KEYS,
  CURSOR_TOOL,
  CURSOR_TOOL_OF,
  GEMINI_OFFLOADED_NOTES,
  GEMINI_TOOL,
  parseMcpToolName,
  type RunnerMessage,
} from "../protocol.js";

type NativeCall =
  | { readonly name: string; readonly server: string; readonly input: WireValue }
  | { readonly name: string; readonly reading: string; readonly input: WireValue };

type CallRead = readonly [callId: string, call: CanonicalToolCall];

type Reader = (message: WireValue) => readonly CallRead[];

export type Canonicalizer = (message: RunnerMessage) => RunnerMessage;

const PICTURE_STAND_IN = "[image]";

const CANONICAL_TOOLS: ReadonlySet<string> = new Set(Object.values(CANONICAL_TOOL));

const isCanonicalTool = (tool: string): tool is CanonicalTool => CANONICAL_TOOLS.has(tool);

function at(value: WireValue | undefined, ...path: readonly string[]): WireValue | undefined {
  return path.reduce<WireValue | undefined>(
    (held, key) => (isRecord(held) ? held[key] : undefined),
    value,
  );
}

function wordsAt(value: WireValue | undefined, ...path: readonly string[]): string | undefined {
  const words = at(value, ...path);

  return isWireString(words) ? words : undefined;
}

function listAt(value: WireValue | undefined, ...path: readonly string[]): readonly WireValue[] {
  const list = at(value, ...path);

  return isWireArray(list) ? list : [];
}

function toolOf(drawn: string): CanonicalTool {
  if (drawn === CLAUDE_CODE_TOOL.AGENT) return CANONICAL_TOOL.SUBAGENT;

  return isCanonicalTool(drawn) ? drawn : CANONICAL_TOOL.OTHER;
}

function canonicalCall(call: NativeCall, output?: WireValue): CanonicalToolCall {
  const answered = output === undefined ? undefined : { output };

  if ("server" in call) {
    const { name, server, input } = call;

    return { tool: CANONICAL_TOOL.MCP, input, ...answered, traits: { name, server } };
  }

  const drawn = drawnCall({ tool: call.reading, input: call.input, output });
  const tool = toolOf(drawn.tool);
  const traits = { name: call.name };

  if (tool === CANONICAL_TOOL.OTHER) return { tool, input: call.input, ...answered, traits };

  return {
    tool,
    input: drawn.input ?? {},
    ...(drawn.output === undefined ? undefined : { output: drawn.output }),
    traits,
  };
}

const isWorkspaceCall = (call: NativeCall | undefined): boolean =>
  call !== undefined && "server" in call && WORKSPACE_MCP_SERVER_NAMES.has(call.server);

function answerText(call: NativeCall | undefined, content: WireValue | undefined): string {
  if (isWireString(content)) return content;

  const texts = (isWireArray(content) ? content : []).map((block) =>
    wordsAt(block, "type") === "text" ? (wordsAt(block, "text") ?? "") : undefined,
  );

  if (isWorkspaceCall(call)) return texts.find((text) => text !== undefined) ?? "";

  return texts.map((text) => text ?? PICTURE_STAND_IN).join("\n");
}

function canonicalizer(read: Reader): Canonicalizer {
  return (message) => {
    // SAFETY: every message is the JSON its harness sent, or the runner's own event, which posts as JSON.
    const calls = read(message as WireValue);

    if (calls.length === 0) return message;
    const canonical: CanonicalCalls = Object.fromEntries(calls);

    return { ...message, [CANONICAL_CALLS_KEY]: canonical };
  };
}

const CLAUDE_UNRECORDED: ReadonlySet<string> = new Set(Object.values(CLAUDE_CODE_UNRECORDED_TOOL));

function claudeCodeCall(name: string, input: WireValue): NativeCall {
  const mcp = parseMcpToolName(name);

  return mcp === undefined
    ? { name, reading: name, input }
    : { name: mcp.tool, server: mcp.server, input };
}

function isAsyncLaunch(call: NativeCall | undefined, message: WireValue, answer: string): boolean {
  if (call?.name !== CLAUDE_CODE_TOOL.AGENT) return false;
  const status = wordsAt(message, "tool_use_result", "status");

  return status === undefined
    ? answer.trimStart().startsWith("Async agent launched")
    : status === "async_launched";
}

export function claudeCodeCanonicalizer(): Canonicalizer {
  const open = new Map<string, NativeCall>();

  const settled = (callId: string, output: WireValue | undefined): readonly CallRead[] => {
    const call = open.get(callId);

    if (call === undefined) return [];
    open.delete(callId);

    return [[callId, canonicalCall(call, output)]];
  };

  return canonicalizer((message) => {
    if (wordsAt(message, "parent_tool_use_id") !== undefined) return [];
    const content = listAt(message, "message", "content");

    switch (wordsAt(message, "type")) {
      case "assistant":
        return content.flatMap((block): readonly CallRead[] => {
          const callId = wordsAt(block, "id");
          const name = wordsAt(block, "name");

          if (wordsAt(block, "type") !== "tool_use" || callId === undefined) return [];

          if (name === undefined || CLAUDE_UNRECORDED.has(name)) return [];
          const call = claudeCodeCall(name, at(block, "input") ?? {});
          open.set(callId, call);

          return [[callId, canonicalCall(call)]];
        });
      case "user":
        return content.flatMap((block): readonly CallRead[] => {
          const callId = wordsAt(block, "tool_use_id");

          if (wordsAt(block, "type") !== "tool_result" || callId === undefined) return [];

          if (at(block, "is_error") === true) return settled(callId, undefined);

          const call = open.get(callId);
          const answer = answerText(call, at(block, "content"));

          if (isAsyncLaunch(call, message, answer)) return [];

          return settled(callId, answer);
        });
      case "system": {
        const callId = wordsAt(message, "tool_use_id");

        if (wordsAt(message, "subtype") !== "task_notification" || callId === undefined) return [];
        const status = wordsAt(message, "status");
        const failed = status === "failed" || wordsAt(message, "reason") === "worker_restart";
        const summary = wordsAt(message, "summary") ?? "";

        return settled(callId, failed ? undefined : summary.trim() === "" ? status : summary);
      }

      default:
        return [];
    }
  });
}

const CODEX_FAILED: ReadonlySet<string | undefined> = new Set([
  "failed",
  "declined",
  "interrupted",
]);

function codexCall(item: WireValue): NativeCall | undefined {
  const type = wordsAt(item, "type");

  switch (type) {
    case "commandExecution":
      return { name: type, reading: CODEX_TOOL.COMMAND_EXECUTION, input: item };
    case "fileChange":
      return { name: type, reading: CODEX_TOOL.FILE_CHANGE, input: item };
    case "webSearch":
      return { name: type, reading: CODEX_TOOL.WEB_SEARCH, input: item };
    case "imageView":
      return { name: type, reading: CODEX_TOOL.IMAGE_VIEW, input: item };
    case "sleep":
      return { name: type, reading: CODEX_TOOL.SLEEP, input: item };
    case "mcpToolCall":
      return {
        name: wordsAt(item, "tool") ?? "",
        server: wordsAt(item, "server") ?? "",
        input: at(item, "arguments") ?? {},
      };
    case "collabAgentToolCall":
      return {
        name: wordsAt(item, "tool") ?? type,
        reading: CODEX_TOOL.SUBAGENT,
        input: {
          tool: at(item, "tool") ?? null,
          prompt: at(item, "prompt") ?? null,
          model: at(item, "model") ?? null,
          effort: at(item, "reasoningEffort") ?? null,
          receiverThreadIds: at(item, "receiverThreadIds") ?? [],
        },
      };
    default:
      return undefined;
  }
}

function codexOutput(call: NativeCall, item: WireValue): WireValue | undefined {
  switch (wordsAt(item, "type")) {
    case "commandExecution":
      return {
        output: wordsAt(item, "aggregatedOutput") ?? "",
        exitCode: at(item, "exitCode") ?? null,
      };
    case "webSearch":
      return {
        query: at(item, "query") ?? "",
        action: at(item, "action") ?? null,
        results: at(item, "results") ?? null,
      };
    case "imageView":
      return PICTURE_STAND_IN;
    case "mcpToolCall":
      return answerText(call, at(item, "result", "content"));
    case "collabAgentToolCall":
      return {
        status: at(item, "status") ?? null,
        agentsStates: at(item, "agentsStates") ?? {},
      };
    default:
      return item;
  }
}

function codexSpawned(item: WireValue): readonly string[] {
  return wordsAt(item, "tool") === "spawnAgent" && !CODEX_FAILED.has(wordsAt(item, "status"))
    ? listAt(item, "receiverThreadIds").filter(isWireString)
    : [];
}

export function codexCanonicalizer(): Canonicalizer {
  const children = new Set<string>();
  const spawns = new Map<string, { readonly callId: string; readonly call: NativeCall }>();

  return canonicalizer((message) => {
    const params = at(message, "params");
    const method = wordsAt(message, "method");
    const child = wordsAt(params, "threadId") ?? "";

    if (method === "thread/started") {
      const id = wordsAt(params, "thread", "id");

      if (id !== undefined && wordsAt(params, "thread", "parentThreadId") !== undefined) {
        children.add(id);
      }

      return [];
    }

    if (method === "turn/completed") {
      const spawn = spawns.get(child);

      if (spawn === undefined) return [];
      spawns.delete(child);
      const status = wordsAt(params, "turn", "status");
      const output = status === "completed" ? { status } : undefined;

      return [[spawn.callId, canonicalCall(spawn.call, output)]];
    }

    if (children.has(child)) return [];

    if (method === "turn/plan/updated") {
      const call = { name: "plan", reading: CODEX_TOOL.TODO_LIST, input: params ?? {} };

      return [[CODEX_TOOL.TODO_LIST, canonicalCall(call)]];
    }

    if (method !== "item/started" && method !== "item/completed") return [];
    const item = at(params, "item") ?? null;
    const callId = wordsAt(item, "id");
    const call = codexCall(item);

    if (callId === undefined || call === undefined) return [];
    const threads = codexSpawned(item);

    for (const thread of threads) {
      children.add(thread);
      spawns.set(thread, { callId, call });
    }

    const answered =
      method === "item/completed" &&
      threads.length === 0 &&
      !CODEX_FAILED.has(wordsAt(item, "status")) &&
      !isRecord(at(item, "error"));

    return [[callId, canonicalCall(call, answered ? codexOutput(call, item) : undefined)]];
  });
}

const CURSOR_CUSTOM_TOOLS = "custom-user-tools";

function cursorCall(name: string, args: WireValue): NativeCall {
  if (name !== "mcp") return { name, reading: CURSOR_TOOL_OF.get(name) ?? name, input: args };
  const provider = wordsAt(args, "providerIdentifier") ?? "";
  const tool = wordsAt(args, "toolName") ?? "";
  const named = provider === CURSOR_CUSTOM_TOOLS ? parseMcpToolName(tool) : undefined;

  return {
    name: named?.tool ?? tool,
    server: named?.server ?? provider,
    input: at(args, "args") ?? {},
  };
}

function cursorOutput(
  call: NativeCall,
  name: string,
  value: WireValue | undefined,
): WireValue | undefined {
  if (name === "mcp") {
    const blocks = listAt(value, "content").map((block) => {
      const text = wordsAt(block, "text", "text");

      return text === undefined ? { type: "image" } : { type: "text", text };
    });

    return answerText(call, blocks);
  }

  if (CURSOR_TOOL_OF.get(name) !== CURSOR_TOOL.TASK || !isRecord(value)) return value;

  return Object.fromEntries(
    CURSOR_TASK_ANSWER_KEYS.flatMap((key) => {
      const answered = value[key];

      return answered === undefined ? [] : [[key, answered] as const];
    }),
  );
}

export function cursorCanonicalizer(): Canonicalizer {
  return canonicalizer((message) => {
    const callId = wordsAt(message, "call_id");
    const name = wordsAt(message, "name");

    if (wordsAt(message, "type") !== "tool_call") return [];

    if (callId === undefined || name === undefined) return [];
    const call = cursorCall(name, at(message, "args") ?? {});
    const status = wordsAt(message, "result", "status");
    const value = at(message, "result", "value");

    const answered =
      wordsAt(message, "status") !== "running" &&
      status !== undefined &&
      status !== "error" &&
      at(value, "isError") !== true;

    return [[callId, canonicalCall(call, answered ? cursorOutput(call, name, value) : undefined)]];
  });
}

const GEMINI_MCP_PREFIX = "mcp_";

const GEMINI_LAZY_MCP = "call_mcp_tool";

const GEMINI_ENDED: ReadonlySet<string | undefined> = new Set(["completed", "failed"]);

function geminiMcpInput(input: WireValue | undefined): WireValue {
  if (!isRecord(input)) return input ?? {};
  const { toolSummary: _summary, ...args } = input;

  return args;
}

function geminiCall(update: WireValue, servers: ReadonlySet<string>): NativeCall {
  const title = wordsAt(update, "title") ?? "";
  const name = wordsAt(update, "name") ?? title;
  const rawInput = at(update, "rawInput");
  const lazyServer = wordsAt(rawInput, "ServerName");
  const lazyTool = wordsAt(rawInput, "ToolName");

  if (name === GEMINI_LAZY_MCP && lazyServer !== undefined && lazyTool !== undefined) {
    return {
      name: lazyTool,
      server: lazyServer,
      input: geminiMcpInput(at(rawInput, "Arguments")),
    };
  }

  const server = [...servers].find((each) => name.startsWith(`${GEMINI_MCP_PREFIX}${each}_`));

  if (server !== undefined) {
    const tool = name.slice(`${GEMINI_MCP_PREFIX}${server}_`.length);

    return { name: tool, server, input: geminiMcpInput(rawInput) };
  }

  const path = { path: wordsAt(listAt(update, "locations")[0], "path") ?? title };

  switch (wordsAt(update, "kind")) {
    case "execute": {
      const command = wordsAt(rawInput, "CommandLine") ?? title;

      return { name, reading: GEMINI_TOOL.COMMAND, input: { command } };
    }

    case "read":
      return { name, reading: GEMINI_TOOL.READ, input: path };
    case "delete":
      return { name, reading: GEMINI_TOOL.DELETE, input: path };
    case "move":
      return { name, reading: GEMINI_TOOL.MOVE, input: path };
    case "edit": {
      const diffs = listAt(update, "content").filter((block) => wordsAt(block, "type") === "diff");

      return { name, reading: GEMINI_TOOL.EDIT, input: { diffs } };
    }

    default:
      return { name, reading: GEMINI_TOOL.TOOL, input: rawInput ?? {} };
  }
}

function geminiOutput(call: NativeCall, update: WireValue): WireValue {
  const output = wordsAt(update, "rawOutput", "output");

  if (output !== undefined) {
    return { output, exitCode: at(update, "rawOutput", "exit_code") ?? 0 };
  }

  const text = answerText(
    call,
    listAt(update, "content").flatMap((block) => {
      const content = wordsAt(block, "type") === "content" ? at(block, "content") : undefined;

      return content === undefined ? [] : [content];
    }),
  );

  return isWorkspaceCall(call) ? text.replace(GEMINI_OFFLOADED_NOTES, "") : text;
}

export function geminiCanonicalizer(serverNames: readonly string[]): Canonicalizer {
  const servers = new Set([...WORKSPACE_MCP_SERVER_NAMES, ...serverNames]);
  const open = new Map<string, NativeCall>();

  return canonicalizer((message) => {
    if (wordsAt(message, "method") !== ACP_SESSION_UPDATE) return [];
    const update = at(message, "params", "update") ?? null;
    const kind = wordsAt(update, "sessionUpdate");

    if (kind === ACP_UPDATE.PLAN) {
      const input = { todos: listAt(update, "entries") };
      const call = { name: "plan", reading: GEMINI_TOOL.PLAN, input };

      return [[GEMINI_TOOL.PLAN, canonicalCall(call)]];
    }

    if (kind !== ACP_UPDATE.TOOL_CALL && kind !== ACP_UPDATE.TOOL_CALL_UPDATE) return [];
    const callId = wordsAt(update, "toolCallId");

    if (callId === undefined) return [];
    const held = open.get(callId);
    const status = wordsAt(update, "status");
    const call = held ?? geminiCall(update, servers);

    if (GEMINI_ENDED.has(status)) {
      open.delete(callId);

      return [
        [
          callId,
          canonicalCall(call, status === "completed" ? geminiOutput(call, update) : undefined),
        ],
      ];
    }

    if (held !== undefined) return [];
    open.set(callId, call);

    return [[callId, canonicalCall(call)]];
  });
}
