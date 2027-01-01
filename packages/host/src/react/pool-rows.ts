import { LIVE_READ } from "@repo/features/live-wire";
import { Schema } from "effect";
import { useMemo } from "react";
import { ACT_KIND } from "../acts.js";
import { HELD_STANDING, heldValue } from "../held-read.js";
import {
  POOL_ROWS_SHOWN,
  type PoolKind,
  type PoolKindIndex,
  type PoolKindRows,
  poolRowsFollowSchema,
} from "../pool-rows.js";
import { type ReadWindow, readWindow } from "../read-window.js";
import { useRead } from "./host-read.js";
import { useLastRows } from "./last-rows.js";
import { liveReadQuery } from "./live-read-query.js";
import { useAccountKey } from "./use-app-state.js";

const readPoolRowsFollow = Schema.decodeUnknownSync(poolRowsFollowSchema);

export function shownOf(shows: number | undefined): { readonly shows: number } | undefined {
  return shows !== undefined && shows >= POOL_ROWS_SHOWN.FEWEST
    ? { shows: Math.min(Math.ceil(shows), POOL_ROWS_SHOWN.MOST) }
    : undefined;
}

export function poolRowsQuery<Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
  shows?: number,
) {
  return liveReadQuery(
    LIVE_READ.POOL_ROWS,
    value === undefined || value.length === 0
      ? undefined
      : {
          ids: [kind, index, value],
          follow: {
            kind: ACT_KIND.POOL_ROWS_FOLLOW,
            retry: ACT_KIND.POOL_ROWS_RETRY,
            key: readPoolRowsFollow({ kind, index, value, ...shownOf(shows) }),
          },
        },
  );
}

export function usePoolRows<Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
  shows?: number,
): ReadWindow<PoolKindRows[Kind]> {
  const query = useMemo(
    () => poolRowsQuery(kind, index, value, shows),
    [kind, index, value, shows],
  );

  const held = useRead(query);
  // SAFETY: the host lays a kind's rows at that kind's place in the pool's slice, which the query names.
  const rows = heldValue(held) as readonly PoolKindRows[Kind][] | undefined;
  const accountKey = useAccountKey();
  const last = useLastRows(JSON.stringify([accountKey, kind, index, value]), rows);
  const enabled = query.asked !== undefined;
  const ready = held.standing === HELD_STANDING.LIVE;
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;

  return useMemo(
    () => readWindow({ enabled, ready, failed, rows }, last),
    [enabled, ready, failed, rows, last],
  );
}
