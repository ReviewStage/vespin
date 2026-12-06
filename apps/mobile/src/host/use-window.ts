import { type ReadWindow, readWindow } from "@repo/host/read-window";
import { useHeldWhileHidden } from "@repo/ui-native";
import {
  type Context,
  type GetResult,
  type InitialQueryBuilder,
  type NonSingleResult,
  type QueryBuilder,
  useLiveQuery,
} from "@tanstack/react-db";
import { useMemo, useState } from "react";

type Followed = {
  readonly subscribeChanges: (
    onChange: () => void,
    options: { readonly includeInitialState: boolean },
  ) => { readonly unsubscribe: () => void };
};

function holdOpen(collection: Followed): () => void {
  const subscription = collection.subscribeChanges(() => undefined, {
    includeInitialState: false,
  });

  return () => subscription.unsubscribe();
}

export function useWindow<Of extends Context & NonSingleResult>(
  query: (q: InitialQueryBuilder) => QueryBuilder<Of> | undefined,
): ReadWindow<GetResult<Of>> {
  const live = useLiveQuery(query);
  useHeldWhileHidden(live.collection, holdOpen);

  // SAFETY: a window is a list, never a `findOne` (`NonSingleResult`), so its query's data is the array of its results.
  const rows = live.data as readonly GetResult<Of>[] | undefined;
  const answered = live.isEnabled && live.isReady ? rows : undefined;

  const [last, keep] = useState(answered);

  if (answered !== undefined && answered !== last) keep(answered);

  return useMemo(
    () =>
      readWindow(
        {
          enabled: live.isEnabled,
          ready: live.isReady,
          failed: live.isLoadingError || live.isCrashed,
          rows: answered,
        },
        last,
      ),
    [live.isEnabled, live.isReady, live.isLoadingError, live.isCrashed, answered, last],
  );
}
