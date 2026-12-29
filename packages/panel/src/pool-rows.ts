import type { AgentTranscriptKey } from "@repo/features/agent-view";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import type {
  POOL_KIND,
  PoolKind,
  PoolKindIndex,
  PoolKindRows,
  PoolRow,
} from "@repo/host/pool-rows";
import { type ReadWindow, readWindow } from "@repo/host/read-window";
import { useMemo, useState } from "react";
import {
  poolRowsQuery,
  poolThreadQuery,
  poolTurnsQuery,
  useHeld,
  useLiveRead,
} from "./live-reads.js";
import { windowAccountOf } from "./tasks/window-account.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

function rowsOf<Row extends PoolRow>(
  held: HeldRead<readonly PoolRow[]>,
): readonly Row[] | undefined {
  if (held.standing !== HELD_STANDING.LIVE && held.standing !== HELD_STANDING.KEPT) {
    return undefined;
  }

  // SAFETY: the host lays a kind's rows at that kind's place in the pool's slice (`heldPoolRows`), a thread's message rows at its place in the threads' slice (`heldPoolThreads`), and a transcript's turns at its place in the turns' slice (`heldPoolTurns`), which the query names.
  return held.value as readonly Row[];
}

function useRowsWindow<Row extends PoolRow>(
  enabled: boolean,
  held: HeldRead<readonly PoolRow[]>,
): ReadWindow<Row> {
  const rows = rowsOf<Row>(held);

  const account = windowAccountOf(useAppStateSlice(selectAccount));

  const [last, keep] = useState({ account, rows });

  if (rows !== undefined && rows !== last.rows) keep({ account, rows });
  const standing = last.account === account ? last.rows : undefined;
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;
  const ready = held.standing === HELD_STANDING.LIVE;

  return useMemo(
    () => readWindow({ enabled, ready, failed, rows }, standing),
    [enabled, ready, rows, failed, standing],
  );
}

export interface PoolRead<Row extends PoolRow> {
  readonly window: ReadWindow<Row>;
  readonly retry: () => Promise<void>;
}

export function usePoolRowsRead<Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
): PoolRead<PoolKindRows[Kind]> {
  const query = poolRowsQuery(kind, index, value);
  const { held, retry } = useLiveRead(query);

  return { window: useRowsWindow<PoolKindRows[Kind]>(query.enabled === true, held), retry };
}

export function usePoolRows<Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
  shows?: number,
): ReadWindow<PoolKindRows[Kind]> {
  const query = poolRowsQuery(kind, index, value, shows);

  return useRowsWindow<PoolKindRows[Kind]>(query.enabled === true, useHeld(query));
}

export function usePoolThreadRows(
  agentId: string,
  root: string | undefined,
): PoolRead<PoolKindRows[typeof POOL_KIND.MESSAGE]> {
  const query = poolThreadQuery(agentId, root);
  const { held, retry } = useLiveRead(query);

  return {
    window: useRowsWindow<PoolKindRows[typeof POOL_KIND.MESSAGE]>(query.enabled === true, held),
    retry,
  };
}

export function usePoolTurnsRows(
  transcript: AgentTranscriptKey | undefined,
): PoolRead<PoolKindRows[typeof POOL_KIND.TURN]> {
  const query = poolTurnsQuery(transcript);
  const { held, retry } = useLiveRead(query);

  return {
    window: useRowsWindow<PoolKindRows[typeof POOL_KIND.TURN]>(query.enabled === true, held),
    retry,
  };
}
