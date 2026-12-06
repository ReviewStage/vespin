import { isWireArray, type WireValue } from "@repo/wire";
import { Predicate } from "effect";

export const TOOL_STATE = {
  INPUT_STREAMING: "input-streaming",
  INPUT_AVAILABLE: "input-available",
  OUTPUT_AVAILABLE: "output-available",
  OUTPUT_ERROR: "output-error",
} as const;

export type ToolState = (typeof TOOL_STATE)[keyof typeof TOOL_STATE];

export const TOOL_BLOCK = {
  COMMAND: "command",
  PATCH: "patch",
  TEXT: "text",
  MARKDOWN: "markdown",
  JSON: "json",
} as const;

type ToolBlockKind = (typeof TOOL_BLOCK)[keyof typeof TOOL_BLOCK];

export interface ToolBlock {
  readonly kind: ToolBlockKind;
  readonly text: string;
}

export const COMMAND_PROMPT = "$ ";

export const BLOCK_TITLE = {
  INPUT: "Input",
  OUTPUT: "Output",
  TERMINAL: "Terminal",
} as const;

export const NO_OUTPUT = "No output";

const NONE = "(none)";

const ACKNOWLEDGMENTS: ReadonlySet<unknown> = new Set(["accepted", "Done.", "done", "ok"]);

const ACKNOWLEDGING_KEYS: ReadonlySet<string> = new Set(["ok", "success"]);

function blockValue(block: ToolBlock): WireValue {
  try {
    return JSON.parse(block.text);
  } catch {
    return block.text;
  }
}

function isContainer<T>(value: T): value is T & object {
  return Predicate.isObjectOrArray(value);
}

function leafWords(value: WireValue, indent: string): string {
  if (isContainer(value)) return NONE;

  return String(value).replaceAll("\n", `\n${indent}  `);
}

function readableLines(value: WireValue, indent: string): string[] {
  if (isWireArray(value) && value.length === 0) return [`${indent}${NONE}`];

  if (isWireArray(value)) {
    return value.flatMap((item) => {
      const [first = "", ...rest] = readableLines(item, `${indent}  `);

      return [`${indent}- ${first.trimStart()}`, ...rest];
    });
  }

  if (!isContainer(value)) return [`${indent}${leafWords(value, indent)}`];

  return Object.entries(value).flatMap(([key, item]) =>
    isContainer(item) && Object.keys(item).length > 0
      ? [`${indent}${key}:`, ...readableLines(item, `${indent}  `)]
      : [`${indent}${key}: ${leafWords(item, indent)}`],
  );
}

export function blockSays(block: ToolBlock, subject: string | undefined): boolean {
  if (subject === undefined || subject === "") return false;

  if (block.text === subject) return true;

  return block.kind === TOOL_BLOCK.JSON && block.text.includes(`: ${JSON.stringify(subject)}`);
}

export function readableBlock(block: ToolBlock): ToolBlock {
  if (block.kind !== TOOL_BLOCK.JSON) return block;
  const value = blockValue(block);

  if (!isContainer(value)) return block;
  const [only, ...more] = Object.values(value);

  if (!isWireArray(value) && Predicate.isString(only) && more.length === 0) {
    return { kind: TOOL_BLOCK.TEXT, text: only };
  }

  return { kind: TOOL_BLOCK.TEXT, text: readableLines(value, "").join("\n") };
}

function acknowledges(block: ToolBlock): boolean {
  if (block.kind !== TOOL_BLOCK.JSON) return false;
  const value = blockValue(block);

  if (!isContainer(value) || isWireArray(value)) return ACKNOWLEDGMENTS.has(value);
  const entries = Object.entries(value);

  return (
    entries.length > 0 &&
    entries.every(
      ([key, item]) => ACKNOWLEDGMENTS.has(item) || (item === true && ACKNOWLEDGING_KEYS.has(key)),
    )
  );
}

export function shownOutput(block: ToolBlock): ToolBlock | undefined {
  return acknowledges(block) ? undefined : readableBlock(block);
}

export function bodyWords(
  input: ToolBlock | undefined,
  output: ToolBlock | undefined,
  errorText: string | undefined,
): readonly string[] {
  if (input?.kind === TOOL_BLOCK.COMMAND) {
    const printed = output === undefined ? "" : readableBlock(output).text;

    return [input.text, printed, errorText ?? ""].filter((words) => words !== "");
  }

  const shown = output === undefined ? undefined : shownOutput(output);
  const answer = shown === undefined || shown.text.trim() !== "" ? shown?.text : NO_OUTPUT;
  const inputWords = input === undefined ? "" : readableBlock(input).text;

  return [inputWords, errorText ?? answer ?? ""].filter((words) => words !== "");
}
