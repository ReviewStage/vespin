import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";

export function turnLinesOf(
  messages: readonly AgentTranscriptMessage[],
): ReadonlyMap<string, string> {
  const lines = new Map<string, string>();
  let opened: string | undefined;

  for (const message of messages) {
    if (message.role === MESSAGE_ROLE.USER) {
      if (message.arrivedIn === undefined) opened = message.id;
      continue;
    }

    if (opened !== undefined) lines.set(message.id, opened);
  }

  return lines;
}
