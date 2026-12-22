import { isRecord, isWireString, type WireValue } from "@repo/wire";
import { redactCredentialsKeepingPaths } from "./credential-redaction.js";

const MAX_ACTIVITY_CHARS = 120;

const MAX_LINE_CHARS = MAX_ACTIVITY_CHARS * 2;

export interface HeardThinking {
  readonly line: string;
  readonly heading?: string;
}

export const NOTHING_HEARD: HeardThinking = { line: "" };

const HEADING_LINE = /^\s*\*\*(?!\s)([^*]+)\*\*\s*$/u;

const HEADING_FORMING = /^\s*(?:\*?$|\*\*)/u;

const NO_HEADING = "-";

function headingOf(line: string): string | undefined {
  if (line.length > MAX_LINE_CHARS) return undefined;
  const words = HEADING_LINE.exec(line)?.[1]?.replaceAll("`", "").replace(/\s+/gu, " ").trim();

  if (words === undefined || words === "") return undefined;
  const shown = redactCredentialsKeepingPaths(words);

  return shown.length > MAX_ACTIVITY_CHARS ? undefined : shown;
}

function formingLine(line: string): string {
  return line.length <= MAX_LINE_CHARS && HEADING_FORMING.test(line) ? line : NO_HEADING;
}

function withHeading(line: string, heading: string | undefined): HeardThinking {
  return heading === undefined ? { line } : { line, heading };
}

export function thinkingHeard(held: HeardThinking, text: string): HeardThinking {
  const lines = `${held.line}${text}`.split("\n");
  const forming = lines.pop() ?? "";
  const heading = lines.map(headingOf).findLast((each) => each !== undefined) ?? held.heading;

  return withHeading(formingLine(forming), heading);
}

export function thinkingActivity(heard: HeardThinking): string | undefined {
  return headingOf(heard.line) ?? heard.heading;
}

function shortened(words: string): string {
  const line = redactCredentialsKeepingPaths(words.replace(/\s+/gu, " ").trim());

  return line.length > MAX_ACTIVITY_CHARS
    ? `${line.slice(0, MAX_ACTIVITY_CHARS - 1).trimEnd()}…`
    : line;
}

function capitalized(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export function toolActivity(summary: string | undefined): string | undefined {
  const said = shortened(summary ?? "");

  return said === "" ? undefined : capitalized(said);
}

export function toolSummaryOf(input: WireValue | undefined, key: string): string | undefined {
  if (input === undefined || !isRecord(input)) return undefined;
  const summary = input[key];

  return summary !== undefined && isWireString(summary) ? summary : undefined;
}
