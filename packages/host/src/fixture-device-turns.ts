import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot, AppTranscript } from "./app-state.js";
import type { PooledTurn } from "./turns-pool.js";

const turnsLaid = new WeakMap<AppTranscript, readonly PooledTurn[]>();

function turnsOf(agentId: string, call: string, rows: AppTranscript): readonly PooledTurn[] {
  const laid = turnsLaid.get(rows);

  if (laid !== undefined) return laid;
  const turns = rows.messages.map((message, seq) => ({ ...message, seq, agentId, call }));
  turnsLaid.set(rows, turns);

  return turns;
}

type Transcripts = AppStateSnapshot[typeof LIVE_READ.TRANSCRIPT];

export function deviceTurnsOf(
  transcripts: Transcripts,
): AppStateSnapshot[typeof LIVE_READ.POOL_TURNS] {
  return Object.fromEntries(
    Object.entries(transcripts).map(([agentId, calls]) => [
      agentId,
      Object.fromEntries(
        Object.entries(calls).flatMap(([call, { rows }]) =>
          rows === undefined || rows.pages === 0
            ? []
            : [[call, { rows: turnsOf(agentId, call, rows) }] as const],
        ),
      ),
    ]),
  );
}

export function deviceTurnsAppState(state: AppStateSnapshot): AppStateSnapshot {
  return { ...state, [LIVE_READ.POOL_TURNS]: deviceTurnsOf(state[LIVE_READ.TRANSCRIPT]) };
}
