import { type ReadWindow, readWindow } from "@repo/host/read-window";
import {
  type Context,
  type GetResult,
  type InitialQueryBuilder,
  type NonSingleResult,
  type QueryBuilder,
  useLiveQuery,
} from "@tanstack/react-db";
import { useMemo, useState } from "react";

export function useWindow<Of extends Context & NonSingleResult>(
  query: (q: InitialQueryBuilder) => QueryBuilder<Of> | undefined,
  landed = true,
): ReadWindow<GetResult<Of>> {
  const live = useLiveQuery(query);

  // SAFETY: a window is a list, never a `findOne` (`NonSingleResult`), so its query's data is the array of its results.
  const rows = live.data as readonly GetResult<Of>[] | undefined;
  const ready = live.isReady && landed;
  const answered = live.isEnabled && ready ? rows : undefined;

  const [last, keep] = useState(answered);

  if (answered !== undefined && answered !== last) keep(answered);

  return useMemo(
    () =>
      readWindow(
        {
          enabled: live.isEnabled,
          ready,
          failed: live.isLoadingError || live.isCrashed,
          rows: answered,
        },
        last,
      ),
    [live.isEnabled, ready, live.isLoadingError, live.isCrashed, answered, last],
  );
}
