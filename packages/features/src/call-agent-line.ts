import { MESSAGE_ROLE } from "@repo/wire";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { AGENT_PART, agentParts } from "./agent-parts.js";
import { agentAtWork } from "./agent-status.js";
import type { AgentStatus, AgentTranscriptMessage } from "./agent-wire.js";
import { toolCallView } from "./tool-call-model.js";

export interface CallAgentLine {
  readonly action?: string;
}

const UNANSWERED: ReadonlySet<string> = new Set([
  TOOL_PART_STATE.INPUT_STREAMING,
  TOOL_PART_STATE.INPUT_AVAILABLE,
]);

function runningAction(messages: readonly AgentTranscriptMessage[]): string | undefined {
  const newest = messages.at(-1);

  if (newest === undefined || newest.role !== MESSAGE_ROLE.ASSISTANT) return undefined;

  const running = agentParts(newest).findLast(
    (part) => part.kind === AGENT_PART.TOOL && UNANSWERED.has(part.state),
  );

  if (running === undefined || running.kind !== AGENT_PART.TOOL) return undefined;
  const { subject } = toolCallView({ tool: running.tool, input: running.input, output: undefined });

  return subject === "" ? undefined : subject;
}

export function callAgentLine(
  status: AgentStatus | undefined,
  messages: readonly AgentTranscriptMessage[],
): CallAgentLine | undefined {
  if (status === undefined || !agentAtWork(status)) return undefined;
  const action = runningAction(messages);

  return action === undefined ? {} : { action };
}
