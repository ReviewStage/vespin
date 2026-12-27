import { Option, Schema } from "effect";
import { isRecord, literalsReadingUnknown, type WireValue, WireValueSchema } from "../index.js";

export const CANONICAL_TOOL = {
  BASH: "bash",
  READ_FILE: "read_file",
  WRITE_FILE: "write_file",
  APPLY_PATCH: "apply_patch",
  GLOB: "glob",
  GREP: "grep",
  READ_WEB_PAGE: "read_web_page",
  WEB_SEARCH: "web_search",
  WRITE_TODOS: "write_todos",
  LOAD_SKILL: "load_skill",
  SLEEP: "sleep",
  SUBAGENT: "subagent",
  MCP: "mcp",
  OTHER: "other",
} as const;

export type CanonicalTool = (typeof CANONICAL_TOOL)[keyof typeof CANONICAL_TOOL];

export const CanonicalToolCallSchema = Schema.Struct({
  tool: literalsReadingUnknown(Object.values(CANONICAL_TOOL), CANONICAL_TOOL.OTHER),
  input: WireValueSchema,
  output: Schema.optionalKey(WireValueSchema),
  traits: Schema.Struct({
    name: Schema.String,
    server: Schema.optionalKey(Schema.String),
  }),
});

export type CanonicalToolCall = typeof CanonicalToolCallSchema.Type;

export interface CanonicalPartField {
  readonly canonical?: CanonicalToolCall;
}

export const CANONICAL_CALLS_KEY = "canonicalCalls";

export type CanonicalCalls = Readonly<Record<string, CanonicalToolCall>>;

const readCanonicalCall = Schema.decodeUnknownOption(CanonicalToolCallSchema);

export function canonicalCallsOf(message: WireValue): ReadonlyMap<string, CanonicalToolCall> {
  const calls = isRecord(message) ? message[CANONICAL_CALLS_KEY] : undefined;

  if (!isRecord(calls)) return new Map();

  return new Map(
    Object.entries(calls).flatMap(([callId, call]) =>
      Option.match(readCanonicalCall(call), {
        onSome: (read) => [[callId, read] as const],
        onNone: () => [],
      }),
    ),
  );
}
