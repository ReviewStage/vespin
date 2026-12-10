import { MESSAGE_ROLE } from "@repo/wire";
import { AGENT_PART, agentParts, type ComputerApp, computerAppsOf } from "./agent-parts.js";
import { AGENT_TOOL } from "./agent-tools.js";
import type { AgentTranscriptMessage } from "./agent-wire.js";
import { computerCallRefused, computerCursor } from "./tool-call-model.js";

interface CursorInUse {
  readonly app: string;
  readonly x: number;
  readonly y: number;
  readonly pressed: boolean;
  readonly callId: string;
}

export interface AppsInUse {
  readonly apps: readonly ComputerApp[];
  readonly using: boolean;
  readonly cursor?: CursorInUse;
}

interface ReadCall {
  readonly tool: string;
  readonly callId: string;
  readonly output: Parameters<typeof computerCallRefused>[0];
}

function* turnCallsNewestFirst(messages: readonly AgentTranscriptMessage[]): Generator<ReadCall> {
  const journal = messages.findLastIndex((message) => message.role === MESSAGE_ROLE.ASSISTANT);
  const open = journal >= 0 && messages[journal]?.finishedAt === undefined;

  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const message = messages[at];

    if (message === undefined) return;

    if (message.role === MESSAGE_ROLE.USER) {
      const steers = message.arrivedIn !== undefined || (open && at > journal);

      if (steers) continue;

      return;
    }

    const parts = agentParts(message);

    for (let index = parts.length - 1; index >= 0; index -= 1) {
      const part = parts[index];

      if (part?.kind === AGENT_PART.TOOL) yield part;
    }
  }
}

export function appsInUse(
  messages: readonly AgentTranscriptMessage[],
  working: boolean,
): AppsInUse | undefined {
  if (!working) return undefined;

  const named = computerAppsOf(messages);
  const calls = [...turnCallsNewestFirst(messages)];

  const appOf = (call: ReadCall): ComputerApp | undefined =>
    call.tool !== AGENT_TOOL.COMPUTER || computerCallRefused(call.output)
      ? undefined
      : named.byCall.get(call.callId);

  const apps = [...new Set(calls.map(appOf))].filter((app) => app !== undefined);
  const top = apps[0];
  const newest = calls[0];

  if (top === undefined || newest === undefined) return undefined;
  const using = appOf(newest) === top;

  for (const call of calls) {
    const app = appOf(call);
    const point = app === undefined ? undefined : computerCursor(call.output);

    if (app === undefined || point === undefined) continue;

    return { apps, using, cursor: { app: app.id, ...point, callId: call.callId } };
  }

  return { apps, using };
}
