import { AGENT_CURSOR_START } from "@repo/features/agent-wire";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import type {
  TranscriptWindowPartRow,
  TranscriptWindowRow,
} from "@repo/features/transcript-window";
import { MESSAGE_ROLE } from "@repo/wire";
import { Effect } from "effect";
import type { LiveFailure } from "../live-follow.js";
import type { TurnsAnswer, TurnsSeal } from "../turns-pool.js";

const WINDOW = 100;

export function windowRow(agentId: string, seq: number, partCount = 1): TranscriptWindowRow {
  return {
    id: `${agentId}-${seq}`,
    seq,
    clientId: `${agentId}-${seq}`,
    role: MESSAGE_ROLE.ASSISTANT,
    partCount,
    metadata: null,
    placedAt: seq,
    finishedAt: null,
    sender: null,
    senderName: null,
    senderModel: null,
    memberId: null,
    memberName: null,
    agentId: null,
    agentTaskId: null,
    journalId: null,
    afterStep: null,
    turnStartedAt: null,
    turnStatus: null,
    turnModel: null,
    turnEffort: null,
    turnUsage: null,
    turnFailure: null,
    turnFastRefused: null,
  };
}

function partRow(messageId: string): TranscriptWindowPartRow {
  return {
    messageId,
    index: 0,
    part: { type: "text", text: messageId },
    cutField: null,
    bytes: null,
    head: null,
    tail: null,
  };
}

function query(rows: readonly unknown[], cursor?: SealedLiveQueryWire["cursor"]) {
  return {
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest: "0",
    rows,
    ...(cursor === undefined ? undefined : { cursor }),
  };
}

export function transcriptRead() {
  const served = new Map<string, readonly TranscriptWindowRow[]>();
  const asked: string[] = [];
  const refused = new Set<string>();

  const answer = ({ key, poll, cursor }: TurnsSeal): Effect.Effect<TurnsAnswer | LiveFailure> => {
    if (poll) return Effect.never;
    asked.push(cursor);

    if (refused.has(key.agentId)) return Effect.succeed({ failure: "not found", gone: true });
    const [seq = 0] = cursor.split(":").map(Number);
    const rows = served.get(key.agentId) ?? [];
    const top = Math.max(0, ...rows.map((row) => row.seq));

    const window = rows
      .filter((row) => row.seq > seq)
      .toSorted((one, other) => other.seq - one.seq)
      .slice(0, WINDOW);

    const parts = window.map((row) => partRow(row.id));

    const moved = {
      next: `${top}:${top}`,
      ...(cursor === AGENT_CURSOR_START ? undefined : { past: cursor }),
    };

    return Effect.succeed({
      url: LIVE_POLL_URL,
      queries: {
        messages: { capability: LIVE_POLL_URL, queryFingerprint: LIVE_POLL_URL, expiresAt: 0 },
        window: query(window, moved),
        windowParts: query(parts, moved),
      },
    });
  };

  return {
    asked,
    serve: (agentId: string, rows: readonly TranscriptWindowRow[]) => served.set(agentId, rows),
    refuse: (agentId: string) => refused.add(agentId),
    seal: answer,
  };
}
