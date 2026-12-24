import { turnOpen } from "./agent-status.js";
import {
  type AgentArchivedBy,
  type AgentFailure,
  type AgentTurn,
  turnStatusOfWord,
} from "./agent-wire.js";

export interface AgentTurnFacts {
  readonly id: string;
  readonly queuedAt: number;
  readonly status: string;
  readonly stopAsked: boolean;
  readonly failure: AgentFailure | undefined;
  readonly waitsUntil: number | null | undefined;
  readonly waitsOnCap: boolean | null | undefined;
  readonly waitsOnDevice: boolean | null | undefined;
}

function turnWaits(
  turn: AgentTurnFacts,
): Pick<AgentTurn, "waitsUntil" | "waitsOnCap" | "waitsOnDevice"> {
  return {
    ...(turn.waitsUntil == null ? undefined : { waitsUntil: turn.waitsUntil }),
    ...(turn.waitsUntil != null && turn.waitsOnCap === true ? { waitsOnCap: true } : undefined),
    ...(turn.waitsOnDevice === true ? { waitsOnDevice: true } : undefined),
  };
}

export function agentTurnView(turn: AgentTurnFacts): AgentTurn {
  const status = turnStatusOfWord(turn.status);

  return {
    id: turn.id,
    queuedAt: turn.queuedAt,
    status,
    ...(turn.stopAsked ? { stopAsked: true } : undefined),
    ...(turn.failure === undefined ? undefined : { failure: turn.failure }),
    ...(turnOpen({ status }) ? turnWaits(turn) : undefined),
  };
}

export interface AgentArchiveFacts {
  readonly by: AgentArchivedBy["by"];
  readonly userId: string;
  readonly agentId?: string | undefined;
  readonly agentName?: string | undefined;
  readonly reason?: string | undefined;
  readonly withTask?: boolean | undefined;
}

export function archivedByView(
  archive: AgentArchiveFacts,
  memberName: string | undefined,
): AgentArchivedBy {
  return {
    by: archive.by,
    ...(memberName === undefined
      ? undefined
      : { member: { userId: archive.userId, name: memberName } }),
    ...(archive.agentId === undefined
      ? undefined
      : { agent: { id: archive.agentId, name: archive.agentName ?? "" } }),
    ...(archive.reason === undefined ? undefined : { reason: archive.reason }),
    ...(archive.withTask === true ? { withTask: true } : undefined),
  };
}
