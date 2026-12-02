import {
  isRecord,
  MESSAGE_ROLE,
  type UnparsedWireValue,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { Predicate } from "effect";
import type { AgentTranscriptMessage } from "./agent-wire.js";

const TOOL_PART_PREFIX = "tool-";

const DYNAMIC_TOOL_PART = "dynamic-tool";

const TEXT_PART = { TYPE: "text", STREAMING: "streaming" } as const;

const MAX_SUBJECT_CHARS = 120;

const SUBJECT_KEYS = [
  "command",
  "file_path",
  "path",
  "pattern",
  "query",
  "url",
  "description",
  "prompt",
] as const;

type PrintedPart =
  | { readonly words: string; readonly settled: boolean }
  | { readonly tool: string; readonly subject: string | undefined; readonly settled: boolean }
  | undefined;

type PartFields = WireRecord;

function isPartFields(value: UnparsedWireValue): value is PartFields {
  return isRecord(value);
}

function stringField(part: PartFields, key: string): string | undefined {
  const value = part[key];

  return Predicate.isString(value) ? value : undefined;
}

function subjectOf(input: UnparsedWireValue): string | undefined {
  if (!isPartFields(input)) return undefined;

  for (const key of SUBJECT_KEYS) {
    const value = stringField(input, key)?.trim().split("\n")[0];

    if (value !== undefined && value.length > 0) {
      return value.length > MAX_SUBJECT_CHARS ? `${value.slice(0, MAX_SUBJECT_CHARS)}…` : value;
    }
  }

  return undefined;
}

function printedPart(part: PartFields): PrintedPart {
  const type = stringField(part, "type") ?? "";
  const state = stringField(part, "state");

  if (type === TEXT_PART.TYPE) {
    return { words: stringField(part, "text") ?? "", settled: state !== TEXT_PART.STREAMING };
  }

  const tool =
    type === DYNAMIC_TOOL_PART
      ? stringField(part, "toolName")
      : type.startsWith(TOOL_PART_PREFIX)
        ? type.slice(TOOL_PART_PREFIX.length)
        : undefined;

  if (tool === undefined) return undefined;

  return {
    tool,
    subject: subjectOf(part.input),
    settled: state !== TOOL_PART_STATE.INPUT_STREAMING,
  };
}

export function transcriptSpeaker(message: AgentTranscriptMessage): string {
  if (message.role === MESSAGE_ROLE.ASSISTANT) return "Agent";

  return message.sentBy?.name ?? "You";
}

type TranscriptPartLinesResult = { readonly lines: readonly string[]; readonly printed: number };

export function transcriptPartLines(
  message: AgentTranscriptMessage,
  printed: number,
  ended: boolean,
): TranscriptPartLinesResult {
  const lines: string[] = [];
  let index = printed;

  for (; index < message.parts.length; index += 1) {
    const stored = message.parts[index];
    const part = isPartFields(stored) ? printedPart(stored) : undefined;

    if (part === undefined) continue;

    if (!part.settled && !ended) break;

    if ("words" in part) {
      if (part.words.trim().length > 0) lines.push(part.words.trimEnd());
    } else {
      lines.push(`  ▸ ${part.tool}${part.subject === undefined ? "" : ` ${part.subject}`}`);
    }
  }

  return { lines, printed: index };
}

export interface TranscriptCallPlace {
  readonly messageId: string;
  readonly index: number;
}

export function transcriptCallPlace(
  messages: readonly AgentTranscriptMessage[],
  callId: string,
): TranscriptCallPlace | undefined {
  for (const message of messages) {
    const index = message.parts.findIndex(
      (part) => isPartFields(part) && stringField(part, "toolCallId") === callId,
    );

    if (index >= 0) return { messageId: message.id, index };
  }

  return undefined;
}

function callWords(value: UnparsedWireValue): string {
  return Predicate.isString(value) ? value : (JSON.stringify(value, null, 2) ?? "");
}

export function wholeCallLines(stored: WireValue): readonly string[] {
  const part = isPartFields(stored) ? stored : {};
  const printed = printedPart(part);
  const tool = printed !== undefined && "tool" in printed ? printed.tool : "call";
  const state = stringField(part, "state");
  const error = stringField(part, "errorText");
  const output = part.output;

  return [
    `${tool}${state === undefined ? "" : ` (${state})`}`,
    "",
    "Input:",
    callWords(part.input),
    ...(state === TOOL_PART_STATE.OUTPUT_ERROR
      ? ["", "Error:", error ?? ""]
      : output === undefined
        ? []
        : ["", "Output:", callWords(output)]),
  ];
}
