import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import type { PoolKind, PoolKindIndex, PoolKindRows, PoolRow } from "@repo/host/pool-rows";
import { type ReadWindow, readWindow } from "@repo/host/read-window";
import { useMemo, useState } from "react";
import { poolRowsQuery, useHeld } from "./live-reads.js";

function rowsOf<Kind extends PoolKind>(
  held: HeldRead<readonly PoolRow[]>,
): readonly PoolKindRows[Kind][] | undefined {
  if (held.standing !== HELD_STANDING.LIVE && held.standing !== HELD_STANDING.KEPT) {
    return undefined;
  }

  // SAFETY: the host lays a kind's rows at that kind's place in the pool's slice (`heldPoolRows`), which the query names.
  return held.value as readonly PoolKindRows[Kind][];
}

export function usePoolRows<Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
  shows?: number,
): ReadWindow<PoolKindRows[Kind]> {
  const query = poolRowsQuery(kind, index, value, shows);
  const enabled = query.enabled === true;
  const held = useHeld(query);

  const rows = rowsOf<Kind>(held);

  const [last, keep] = useState(rows);

  if (rows !== undefined && rows !== last) keep(rows);
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;

  return useMemo(
    () => readWindow({ enabled, ready: rows !== undefined, failed, rows }, last),
    [enabled, rows, failed, last],
  );
}
