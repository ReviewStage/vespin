import { Buffer } from "node:buffer";
import { AGENT_TOOL, CLAUDE_CODE_TOOL, CURSOR_TOOL, GEMINI_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { TOOL_CALL_SETTLEMENT, type ToolCallSettlement } from "@repo/features/turn-run";
import {
  isRecord,
  isWireArray,
  isWireString,
  type UnparsedWireValue,
  type WireRecord,
  type WireValue,
} from "@repo/wire";

export const MAX_PERSISTED_TOOL_BYTES = AGENT_BOUNDS.MAX_PART_CHARS;

const ARRAY_OMISSION_HEADROOM_BYTES = 128;

const ARRAY_HALF_BYTES = Math.floor((MAX_PERSISTED_TOOL_BYTES - ARRAY_OMISSION_HEADROOM_BYTES) / 2);

const MIN_DISTRIBUTED_STRING_BYTES = 128;

const MAX_AGGREGATE_STRUCT_BYTES = MAX_PERSISTED_TOOL_BYTES * 2;

const FILE_READ_TOOLS: ReadonlySet<string> = new Set([
  AGENT_TOOL.READ_FILE,
  CLAUDE_CODE_TOOL.READ,
  CURSOR_TOOL.READ,
  GEMINI_TOOL.READ,
]);

const FILE_READ_META_KEYS = [
  "path",
  "filePath",
  "startLine",
  "endLine",
  "offset",
  "limit",
  "lineCount",
  "totalLines",
  "truncated",
] as const;

const PRESERVED_INPUT_KEYS: ReadonlySet<string> = new Set([
  "path",
  "file_path",
  "filePath",
  "notebook_path",
  "cwd",
  "pageId",
  "version",
  "startLine",
  "endLine",
  "offset",
  "limit",
]);

const PRESERVED_OUTPUT_STRUCT_KEYS: ReadonlySet<string> = new Set([
  "usageLimit",
  "exitCode",
  "status",
  "reason",
  "why",
  "outcome",
  "machine",
  "owner",
  "others",
  "missingPermissions",
  "connectMac",
  "setup",
  "app",
  "cursor",
  "agent",
  "task",
  "page",
  "thread",
  "issue",
  "wakeup",
  "url",
  "number",
  "messageId",
  "model",
  "effort",
]);

const SURROGATE_HIGH_START = 0xd800;
const SURROGATE_HIGH_END = 0xdbff;
const SURROGATE_LOW_START = 0xdc00;
const SURROGATE_LOW_END = 0xdfff;

function codePointBytes(code: number): number {
  if (code <= 0x7f) return 1;

  if (code <= 0x7ff) return 2;

  if (code <= 0xffff) return 3;

  return 4;
}

function takePrefixBytes(text: string, limit: number): string {
  let index = 0;
  let used = 0;

  while (index < text.length) {
    const code = text.codePointAt(index);

    if (code === undefined) break;
    const bytes = codePointBytes(code);

    if (used + bytes > limit) break;
    used += bytes;
    index += code > 0xffff ? 2 : 1;
  }

  return text.slice(0, index);
}

function takeSuffixBytes(text: string, limit: number): string {
  let index = text.length;
  let used = 0;

  while (index > 0) {
    const low = text.charCodeAt(index - 1);
    const high = index >= 2 ? text.charCodeAt(index - 2) : 0;

    const pair =
      low >= SURROGATE_LOW_START &&
      low <= SURROGATE_LOW_END &&
      high >= SURROGATE_HIGH_START &&
      high <= SURROGATE_HIGH_END;

    const start = pair ? index - 2 : index - 1;
    const code = text.codePointAt(start);

    if (code === undefined) break;
    const bytes = codePointBytes(code);

    if (used + bytes > limit) break;
    used += bytes;
    index = start;
  }

  return text.slice(index);
}

export function capToolText(text: string, maxBytes: number = MAX_PERSISTED_TOOL_BYTES): string {
  const totalBytes = Buffer.byteLength(text, "utf8");

  if (totalBytes <= maxBytes) return text;
  const half = Math.floor(maxBytes / 2);
  const head = takePrefixBytes(text, half);
  const tail = takeSuffixBytes(text, half);
  const omitted = totalBytes - Buffer.byteLength(head, "utf8") - Buffer.byteLength(tail, "utf8");

  if (omitted <= 0) return text;

  return `${head}\n… (${omitted} bytes omitted) …\n${tail}`;
}

function lineCountOf(text: string): number {
  return text === "" ? 0 : text.split("\n").length;
}

function isUsageLimitOutput(output: UnparsedWireValue): boolean {
  return isRecord(output) && "usageLimit" in output;
}

function serializedBytes(value: WireValue): number {
  const encoded = JSON.stringify(value);

  return encoded === undefined ? 0 : Buffer.byteLength(encoded, "utf8");
}

function countOversizedStrings(
  value: WireValue,
  preservedKeys: ReadonlySet<string>,
  threshold: number,
): number {
  if (isWireString(value)) return Buffer.byteLength(value, "utf8") > threshold ? 1 : 0;

  if (isWireArray(value)) {
    return value.reduce<number>(
      (sum, item) => sum + countOversizedStrings(item, preservedKeys, threshold),
      0,
    );
  }

  if (!isRecord(value)) return 0;

  return Object.entries(value).reduce(
    (sum, [key, item]) =>
      preservedKeys.has(key) ? sum : sum + countOversizedStrings(item, preservedKeys, threshold),
    0,
  );
}

function trimInputNode(value: WireValue, maxStringBytes: number): WireValue {
  if (isWireString(value)) return capToolText(value, maxStringBytes);

  if (isWireArray(value)) return value.map((item) => trimInputNode(item, maxStringBytes));

  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      PRESERVED_INPUT_KEYS.has(key) ? item : trimInputNode(item, maxStringBytes),
    ]),
  );
}

export function trimToolInput(input: UnparsedWireValue): UnparsedWireValue {
  if (input === undefined) return undefined;
  const trimmed = trimInputNode(input, MAX_PERSISTED_TOOL_BYTES);

  if (serializedBytes(trimmed) <= MAX_AGGREGATE_STRUCT_BYTES) return trimmed;
  const count = countOversizedStrings(input, PRESERVED_INPUT_KEYS, MIN_DISTRIBUTED_STRING_BYTES);

  if (count <= 1) return trimmed;

  const perStringBytes = Math.max(
    MIN_DISTRIBUTED_STRING_BYTES,
    Math.floor(MAX_PERSISTED_TOOL_BYTES / count),
  );

  return trimInputNode(input, perStringBytes);
}

function trimOutputArray(items: readonly WireValue[]): WireValue {
  const mapped = items.map(trimOutputNode);

  if (serializedBytes(mapped) <= MAX_PERSISTED_TOOL_BYTES) return mapped;
  const head: WireValue[] = [];
  let headBytes = 0;

  for (const item of mapped) {
    const bytes = serializedBytes(item) + 1;

    if (head.length > 0 && headBytes + bytes > ARRAY_HALF_BYTES) break;
    head.push(item);
    headBytes += bytes;
  }

  const tail: WireValue[] = [];
  let tailBytes = 0;

  for (let index = mapped.length - 1; index >= head.length; index -= 1) {
    const item = mapped[index];

    if (item === undefined) break;
    const bytes = serializedBytes(item) + 1;

    if (tail.length > 0 && tailBytes + bytes > ARRAY_HALF_BYTES) break;
    tail.push(item);
    tailBytes += bytes;
  }

  tail.reverse();
  const omitted = mapped.length - head.length - tail.length;

  if (omitted <= 0) return mapped;

  if (mapped.every(isWireString)) {
    return [...head, `… (${omitted} items omitted) …`, ...tail];
  }

  return [...head, ...tail];
}

function trimOutputRecord(record: WireRecord, maxStringBytes: number): WireRecord {
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [key, trimOutputNode(item, maxStringBytes)]),
  );
}

function trimOutputNode(
  value: WireValue,
  maxStringBytes: number = MAX_PERSISTED_TOOL_BYTES,
): WireValue {
  if (isWireString(value)) return capToolText(value, maxStringBytes);

  if (isWireArray(value)) return trimOutputArray(value);

  if (!isRecord(value)) return value;

  return trimOutputRecord(value, maxStringBytes);
}

function hasPreservedStructKey(record: WireRecord): boolean {
  return Object.keys(record).some((key) => PRESERVED_OUTPUT_STRUCT_KEYS.has(key));
}

function trimPreservedOutputRecord(original: WireRecord, trimmed: WireRecord): WireRecord {
  const count = countOversizedStrings(
    original,
    PRESERVED_OUTPUT_STRUCT_KEYS,
    MIN_DISTRIBUTED_STRING_BYTES,
  );

  const tightened =
    count <= 1
      ? trimmed
      : trimOutputRecord(
          original,
          Math.max(MIN_DISTRIBUTED_STRING_BYTES, Math.floor(MAX_PERSISTED_TOOL_BYTES / count)),
        );

  if (serializedBytes(tightened) <= MAX_AGGREGATE_STRUCT_BYTES) return tightened;

  const kept: Record<string, WireValue> = {};
  const extra: Record<string, WireValue> = {};

  for (const [key, item] of Object.entries(tightened)) {
    if (PRESERVED_OUTPUT_STRUCT_KEYS.has(key)) kept[key] = item;
    else extra[key] = item;
  }

  if (Object.keys(extra).length > 0) {
    kept.truncatedOutput = capToolText(JSON.stringify(extra), MAX_PERSISTED_TOOL_BYTES);
  }

  return kept;
}

function trimOutputValue(output: UnparsedWireValue): UnparsedWireValue {
  if (output === undefined) return undefined;

  if (isWireString(output)) return capToolText(output);

  if (isUsageLimitOutput(output)) return output;
  const trimmed = trimOutputNode(output);
  const serialized = JSON.stringify(trimmed);

  if (
    serialized === undefined ||
    Buffer.byteLength(serialized, "utf8") <= MAX_PERSISTED_TOOL_BYTES
  ) {
    return trimmed;
  }

  if (isRecord(output) && isRecord(trimmed) && hasPreservedStructKey(trimmed)) {
    return trimPreservedOutputRecord(output, trimmed);
  }

  return capToolText(serialized);
}

function trimFileReadOutput(output: UnparsedWireValue): UnparsedWireValue {
  if (isWireString(output)) {
    return {
      lineCount: lineCountOf(output),
      bytes: Buffer.byteLength(output, "utf8"),
    };
  }

  if (!isRecord(output)) return trimOutputValue(output);

  const body = isWireString(output.content)
    ? output.content
    : isWireString(output.text)
      ? output.text
      : undefined;

  if (body === undefined) return trimOutputValue(output);

  const meta: Record<string, WireValue> = {};

  for (const key of FILE_READ_META_KEYS) {
    const value = output[key];

    if (value !== undefined) meta[key] = value;
  }

  if (meta.lineCount === undefined) meta.lineCount = lineCountOf(body);
  meta.bytes = Buffer.byteLength(body, "utf8");

  return meta;
}

function trimReadPageOutput(output: UnparsedWireValue): UnparsedWireValue {
  if (!isRecord(output) || !isRecord(output.page) || !isWireString(output.page.html)) {
    return trimOutputValue(output);
  }

  const { html: _html, ...pageMeta } = output.page;

  return { ...output, page: trimOutputNode(pageMeta) };
}

export function trimToolSettlement(
  name: string,
  settlement: ToolCallSettlement,
): ToolCallSettlement {
  if (settlement.state === TOOL_CALL_SETTLEMENT.OUTPUT_ERROR) {
    return {
      ...settlement,
      errorText: capToolText(settlement.errorText),
      output: trimOutputValue(settlement.output),
    };
  }

  if (isUsageLimitOutput(settlement.output)) return settlement;

  if (FILE_READ_TOOLS.has(name)) {
    return { ...settlement, output: trimFileReadOutput(settlement.output) };
  }

  if (name === AGENT_TOOL.READ_PAGE) {
    return { ...settlement, output: trimReadPageOutput(settlement.output) };
  }

  return { ...settlement, output: trimOutputValue(settlement.output) };
}
