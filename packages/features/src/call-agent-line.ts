import { MESSAGE_ROLE } from "@repo/wire";
import { AGENT_PART, agentParts } from "./agent-parts.js";
import type { AgentStatus, AgentTranscriptMessage } from "./agent-wire.js";
import { agentStillWriting } from "./task-agents-model.js";
import { TOOL_STATE } from "./tool-call-block.js";
import { toolCallView } from "./tool-call-model.js";

export interface CallAgentLine {
  readonly action?: string;
}

const UNANSWERED: ReadonlySet<string> = new Set([
  TOOL_STATE.INPUT_STREAMING,
  TOOL_STATE.INPUT_AVAILABLE,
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
  if (status === undefined || !agentStillWriting(status)) return undefined;
  const action = runningAction(messages);

  return action === undefined ? {} : { action };
}
