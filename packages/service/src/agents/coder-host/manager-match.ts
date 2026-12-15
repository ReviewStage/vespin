import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  type ResolvableManagerInstructions,
  resolvedManagerInstructions,
} from "@repo/features/manager-templates";

const OWNS_CHARS = 160;

export function firstLineOf(text: string | null, bound: number): string | null {
  const line = text
    ?.split("\n")
    .map((each) => each.replace(/^[\s#>*-]+/u, "").trim())
    .find((each) => each.length > 0);

  if (line === undefined) return null;

  return line.length <= bound ? line : `${line.slice(0, bound - 1)}…`;
}

export function ownsOf(manager: ResolvableManagerInstructions): string | null {
  return firstLineOf(resolvedManagerInstructions(manager), OWNS_CHARS);
}

export const FIND_FIRST_WORDS =
  "Before you make a Manager, a task, or an agent for a request, find what already stands for " +
  `it: ${AGENT_TOOL.LIST_AGENTS} with a word of the project's or repository's name, manager ` +
  `true and archived false for the Managers, and ${AGENT_TOOL.LIST_TASKS} with the same word, ` +
  "whose tasks name the Manager they are under. Reuse a match that can take work, never one " +
  `archived or failed for good, which ${AGENT_TOOL.READ_AGENT} tells of a Manager a task ` +
  "names: message its Manager or start on its task. Make a new one only where none " +
  "fits or the member asked for a new one.";

export const REUSE_FIRST_WORDS =
  `Look first with ${AGENT_TOOL.LIST_AGENTS} and ${AGENT_TOOL.LIST_TASKS} by a word of the ` +
  "project's name, and reuse a Manager or task that fits rather than making another.";
