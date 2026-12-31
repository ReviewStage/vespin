import {
  type Context,
  type GetResult,
  type InitialQueryBuilder,
  type NonSingleResult,
  type QueryBuilder,
  useLiveQuery,
} from "@tanstack/react-db";
import { useMemo } from "react";
import { type ReadWindow, readWindow } from "../read-window.js";
import { useHostData } from "./host-data.js";
import { useLastRows } from "./last-rows.js";
import { useAccountKey } from "./use-app-state.js";

interface Followed {
  readonly subscribeChanges: (
    onChange: () => void,
    options: { readonly includeInitialState: boolean },
  ) => { readonly unsubscribe: () => void };
}

function holdOpen(collection: Followed): () => void {
  const subscription = collection.subscribeChanges(() => undefined, {
    includeInitialState: false,
  });

  return () => subscription.unsubscribe();
}

export function useWindow<Of extends Context & NonSingleResult>(
  query: (q: InitialQueryBuilder) => QueryBuilder<Of> | undefined,
): ReadWindow<GetResult<Of>> {
  const { useHiddenHold } = useHostData();
  const live = useLiveQuery(query);
  useHiddenHold<Followed>(live.collection, holdOpen);

  // SAFETY: a window is a list, never a `findOne` (`NonSingleResult`), so its query's data is the array of its results.
  const rows = live.data as readonly GetResult<Of>[] | undefined;
  const answered = live.isEnabled && live.isReady ? rows : undefined;
  const last = useLastRows(useAccountKey(), answered);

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
