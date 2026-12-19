import type Anthropic from "@anthropic-ai/sdk";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { Predicate } from "effect";
import type { EvalCase } from "./cases.js";
import type { ToolCall } from "./checks.js";

export const MODEL = "claude-opus-5-5";

export const EFFORT = "high";

const MAX_CALLS = 4;

const ENDS_THE_CASE: ReadonlySet<string> = new Set([
  AGENT_TOOL.SEND_TO_USER,
  AGENT_TOOL.REACT_CHAT,
]);

const DEFAULT_ANSWER = JSON.stringify({ status: "accepted" });

const TRACE_ROLE = {
  SYSTEM: "system",
  USER: "user",
  ASSISTANT: "assistant",
  TOOL_CALL: "tool_call",
  TOOL_RESULT: "tool_result",
} as const;

type TraceRole = (typeof TRACE_ROLE)[keyof typeof TRACE_ROLE];

interface TraceTurn {
  readonly role: TraceRole;
  readonly content: string;
  readonly name?: string;
}

interface UsageTotal {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_creation_input_tokens: number;
  readonly cache_read_input_tokens: number;
}

export interface CaseRun {
  readonly calls: readonly ToolCall[];
  readonly trace: readonly TraceTurn[];
  readonly model: string;
  readonly usage: UsageTotal;
  readonly stopReason: string | null;
}

const NO_USAGE: UsageTotal = {
  input_tokens: 0,
  output_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
};

function addedUsage(total: UsageTotal, usage: Anthropic.Usage): UsageTotal {
  return {
    input_tokens: total.input_tokens + usage.input_tokens,
    output_tokens: total.output_tokens + usage.output_tokens,
    cache_creation_input_tokens:
      total.cache_creation_input_tokens + (usage.cache_creation_input_tokens ?? 0),
    cache_read_input_tokens: total.cache_read_input_tokens + (usage.cache_read_input_tokens ?? 0),
  };
}

function historyTrace(message: Anthropic.MessageParam): readonly TraceTurn[] {
  if (Predicate.isString(message.content)) {
    return [
      {
        role: message.role === "user" ? TRACE_ROLE.USER : TRACE_ROLE.ASSISTANT,
        content: message.content,
      },
    ];
  }

  return message.content.flatMap((block): readonly TraceTurn[] => {
    if (block.type === "text") {
      return [
        {
          role: message.role === "user" ? TRACE_ROLE.USER : TRACE_ROLE.ASSISTANT,
          content: block.text,
        },
      ];
    }

    if (block.type === "tool_use") {
      return [
        { role: TRACE_ROLE.TOOL_CALL, name: block.name, content: JSON.stringify(block.input) },
      ];
    }

    if (block.type === "tool_result") {
      return [{ role: TRACE_ROLE.TOOL_RESULT, content: JSON.stringify(block.content) }];
    }

    return [];
  });
}

function answerOf(evalCase: EvalCase, name: string): string {
  return evalCase.answers[name] ?? DEFAULT_ANSWER;
}

export async function runCase(
  client: Anthropic,
  evalCase: EvalCase,
  system: string,
  tools: readonly Anthropic.Tool[],
): Promise<CaseRun> {
  const messages: Anthropic.MessageParam[] = [
    ...evalCase.history,
    { role: "user", content: evalCase.turn },
  ];

  const trace: TraceTurn[] = [
    { role: TRACE_ROLE.SYSTEM, content: system },
    ...evalCase.history.flatMap(historyTrace),
    { role: TRACE_ROLE.USER, content: evalCase.turn },
  ];

  const calls: ToolCall[] = [];
  let usage = NO_USAGE;
  let model = MODEL;
  let stopReason: string | null = null;

  for (let call = 0; call < MAX_CALLS; call += 1) {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: [...tools],
      messages,
      output_config: { effort: EFFORT },
    });

    usage = addedUsage(usage, response.usage);
    model = response.model;
    stopReason = response.stop_reason;
    messages.push({ role: "assistant", content: response.content });

    const used = response.content.flatMap((block) => {
      if (block.type === "text" && block.text.trim().length > 0) {
        trace.push({ role: TRACE_ROLE.ASSISTANT, content: block.text });
      }

      if (block.type !== "tool_use") return [];
      trace.push({
        role: TRACE_ROLE.TOOL_CALL,
        name: block.name,
        content: JSON.stringify(block.input),
      });

      return [block];
    });

    calls.push(...used.map((block) => ({ name: block.name, input: block.input })));

    if (used.length === 0 || used.some((block) => ENDS_THE_CASE.has(block.name))) break;

    const results = used.map((block) => {
      const content = answerOf(evalCase, block.name);
      trace.push({ role: TRACE_ROLE.TOOL_RESULT, name: block.name, content });

      return { type: "tool_result" as const, tool_use_id: block.id, content };
    });

    messages.push({ role: "user", content: results });
  }

  return { calls, trace, model, usage, stopReason };
}
