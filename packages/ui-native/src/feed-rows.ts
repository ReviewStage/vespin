import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ALWAYS_RESTING, type ListRest } from "./new-above.js";
import { useRecycledRow } from "./recycled-row.js";

export interface RowSight {
  readonly shown: boolean;
  readonly read: boolean;
}

export const OUT_OF_SIGHT: RowSight = { shown: false, read: false };

type SeesRow = (sight: RowSight) => void;

interface FeedSight {
  readonly watch: (key: string, sees: SeesRow) => () => void;
}

interface FeedRows {
  readonly column: number;
  readonly rest: ListRest;
  readonly sight: FeedSight | undefined;
  readonly first: (key: string) => boolean;
}

export const FeedRowsContext = createContext<FeedRows>({
  column: 0,
  rest: ALWAYS_RESTING,
  sight: undefined,
  first: () => true,
});

export function useFeedRows(): FeedRows {
  return useContext(FeedRowsContext);
}

export function useRowSight(sees: SeesRow | undefined) {
  const row = useRecycledRow();
  const { sight } = useFeedRows();
  const watched = sees !== undefined;
  const heard = useRef(sees);

  useLayoutEffect(() => {
    heard.current = sees;
  });

  useEffect(() => {
    if (!watched || row === undefined || sight === undefined) return undefined;
    const drawn = heard.current;
    let told = OUT_OF_SIGHT;

    const stop = sight.watch(row, (now) => {
      told = now;
      heard.current?.(now);
    });

    return () => {
      stop();

      if (told.shown) drawn?.(OUT_OF_SIGHT);
    };
  }, [row, sight, watched]);
}

export function useFeedSight(sightOf: (key: string) => RowSight) {
  const [rows] = useState(() => new Map<SeesRow, { readonly key: string; told: RowSight }>());

  const look = useCallback(() => {
    for (const [sees, row] of rows) {
      const now = sightOf(row.key);

      if (now.shown === row.told.shown && now.read === row.told.read) continue;
      row.told = now;
      sees(now);
    }
  }, [rows, sightOf]);

  const watch = useCallback(
    (key: string, sees: SeesRow) => {
      const row = { key, told: OUT_OF_SIGHT };
      rows.set(sees, row);
      const now = sightOf(key);

      if (now.shown) {
        row.told = now;
        sees(now);
      }

      return () => {
        rows.delete(sees);
      };
    },
    [rows, sightOf],
  );

  return { look, watch };
}
