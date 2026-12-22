import { isRecord, isWireString, type WireValue } from "@repo/wire";
import { BOOT_STEP } from "./agent-boot.js";
import { bootStartingWords } from "./agent-boot-words.js";
import type { AgentMachineKind, AgentTranscriptMessage } from "./agent-wire.js";
import { drawnCall } from "./native-tool-calls.js";
import { toolCallView } from "./tool-call-model.js";
import { calledFile, callLine } from "./turn-rows.js";

export const TURN_ACTIVITY = {
  THINKING: "Thinking",
  MAX_CHARS: 120,
} as const;

export interface HeardThinking {
  readonly line: string;
  readonly heading?: string;
}

export const NOTHING_HEARD: HeardThinking = { line: "" };

const HEADING_LINE = /^\s*\*\*(?!\s)([^*]+)\*\*\s*$/u;

function headingOf(line: string): string | undefined {
  const words = HEADING_LINE.exec(line)?.[1]?.replaceAll("`", "").replace(/\s+/gu, " ").trim();

  return words === undefined || words === "" || words.length > TURN_ACTIVITY.MAX_CHARS
    ? undefined
    : words;
}

function withHeading(line: string, heading: string | undefined): HeardThinking {
  return heading === undefined ? { line } : { line, heading };
}

export function thinkingHeard(held: HeardThinking, text: string): HeardThinking {
  const lines = `${held.line}${text}`.split("\n");
  const forming = lines.pop() ?? "";
  const heading = lines.map(headingOf).findLast((each) => each !== undefined) ?? held.heading;

  return withHeading(forming.slice(0, TURN_ACTIVITY.MAX_CHARS * 2), heading);
}

export function thinkingActivity(heard: HeardThinking): string {
  return headingOf(heard.line) ?? heard.heading ?? TURN_ACTIVITY.THINKING;
}

const UNDER_WAY: ReadonlyMap<string, string> = new Map([
  ["Acted", "Acting"],
  ["Archived", "Archiving"],
  ["Asked", "Asking"],
  ["Canceled", "Canceling"],
  ["Changed", "Changing"],
  ["Clicked", "Clicking"],
  ["Closed", "Closing"],
  ["Deleted", "Deleting"],
  ["Drafted", "Drafting"],
  ["Dragged", "Dragging"],
  ["Edited", "Editing"],
  ["Ended", "Ending"],
  ["Fetched", "Fetching"],
  ["Filed", "Filing"],
  ["Forgot", "Forgetting"],
  ["Listed", "Listing"],
  ["Loaded", "Loading"],
  ["Looked", "Looking"],
  ["Made", "Making"],
  ["Marked", "Marking"],
  ["Messaged", "Messaging"],
  ["Moved", "Moving"],
  ["Opened", "Opening"],
  ["Posted", "Posting"],
  ["Pressed", "Pressing"],
  ["Ran", "Running"],
  ["Reacted", "Reacting"],
  ["Read", "Reading"],
  ["Recalled", "Recalling"],
  ["Reopened", "Reopening"],
  ["Replied", "Replying"],
  ["Resolved", "Resolving"],
  ["Said", "Saying"],
  ["Saved", "Saving"],
  ["Scrolled", "Scrolling"],
  ["Searched", "Searching"],
  ["Sent", "Sending"],
  ["Set", "Setting"],
  ["Shared", "Sharing"],
  ["Showed", "Showing"],
  ["Started", "Starting"],
  ["Stopped", "Stopping"],
  ["Suggested:", "Suggesting:"],
  ["Took", "Taking"],
  ["Typed", "Typing"],
  ["Unarchived", "Unarchiving"],
  ["Updated", "Updating"],
  ["Used", "Using"],
  ["Waited", "Waiting"],
  ["Went", "Going"],
  ["Withdrew", "Withdrawing"],
  ["Wrote", "Writing"],
]);

export function underWay(verb: string): string {
  const [first = "", ...rest] = verb.split(" ");

  return [UNDER_WAY.get(first) ?? first, ...rest].join(" ");
}

function shortened(words: string): string {
  const line = words.replace(/\s+/gu, " ").trim();

  return line.length > TURN_ACTIVITY.MAX_CHARS
    ? `${line.slice(0, TURN_ACTIVITY.MAX_CHARS - 1).trimEnd()}…`
    : line;
}

function capitalized(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export interface StartedCall {
  readonly tool: string;
  readonly input: WireValue | undefined;
  readonly summary?: string | undefined;
}

export function toolActivity({ tool, input, summary }: StartedCall): string {
  const said = shortened(summary ?? "");

  if (said !== "") return capitalized(said);
  const drawn = drawnCall({ tool, input, output: undefined });
  const view = toolCallView({ tool: drawn.tool, input: drawn.input, output: undefined });
  const { verb, subject, code } = callLine(view.kind, view.subject, view.description);

  if (view.description !== undefined && code) return capitalized(shortened(verb));
  const file = calledFile(view.kind, view.files)?.split("/").at(-1);
  const words = [underWay(verb), file ?? subject].filter(Boolean).join(" ");

  return shortened(words).replace(/:$/u, "");
}

export function toolSummaryOf(input: WireValue | undefined, key: string): string | undefined {
  if (input === undefined || !isRecord(input)) return undefined;
  const summary = input[key];

  return summary !== undefined && isWireString(summary) ? summary : undefined;
}

export interface TurnStage {
  readonly queued: boolean;
  readonly machine: AgentMachineKind;
  readonly host: string | undefined;
  readonly journal: Pick<AgentTranscriptMessage, "parts" | "activity"> | undefined;
}

export function turnStageWords({ queued, machine, host, journal }: TurnStage): string | undefined {
  if (queued) return bootStartingWords(machine, host, BOOT_STEP.AGENT);

  if (journal === undefined || journal.parts.length === 0) return `${TURN_ACTIVITY.THINKING}…`;
  const { activity } = journal;

  return activity === undefined || activity.endsWith("…") ? activity : `${activity}…`;
}
