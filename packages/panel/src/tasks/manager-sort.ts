import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import {
  DEFAULT_MANAGER_SORT,
  MANAGER_SORT,
  type ManagerSort,
} from "@repo/features/workspace-managers-model";
import { createStore, useSelector } from "@tanstack/react-store";
import { Option, Schema } from "effect";
import { useCallback, useMemo } from "react";
import { useSteadyDoor } from "../steady-door.js";
import { keptKey, useKept } from "../use-kept.js";
import { useKeptMovedUp, useViewChoice } from "../view-choices.js";

const storedSorts = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Literals(Object.values(MANAGER_SORT))),
);

type StoredSorts = typeof storedSorts.Type;

const KEPT = { SORTS: keptKey("app.sidebarManagerSorts", storedSorts) } as const;

const stagedSortsStore = createStore<StoredSorts>({});

export interface ManagerSortControl {
  readonly sort: ManagerSort;
  readonly onSort: (sort: ManagerSort) => void;
}

export function useManagerSort(
  workspaceId: string | undefined,
  staged: boolean,
): ManagerSortControl {
  const place = staged ? undefined : workspaceId;
  const choice = useViewChoice(VIEW_CHOICE_KEY.MANAGER_SORT, place);
  const [kept, , changeKept] = useKept<StoredSorts>(KEPT.SORTS, {});
  const stagedSorts = useSelector(stagedSortsStore);

  const forgetKept = useCallback(() => {
    if (place === undefined) return;
    changeKept(({ [place]: _moved, ...rest }) => rest);
  }, [place, changeKept]);

  useKeptMovedUp(
    VIEW_CHOICE_KEY.MANAGER_SORT,
    place,
    choice,
    place === undefined ? undefined : kept[place],
    forgetKept,
  );

  const stagedSort = workspaceId === undefined ? undefined : stagedSorts[workspaceId];
  const chosen = staged ? stagedSort : Option.getOrUndefined(choice.value);

  const onSort = useSteadyDoor((next: ManagerSort) => {
    if (workspaceId === undefined) return;

    if (staged) {
      stagedSortsStore.setState((sorts) => ({ ...sorts, [workspaceId]: next }));

      return;
    }

    choice.choose(next);
  });

  const sort = chosen ?? DEFAULT_MANAGER_SORT;

  return useMemo(() => ({ sort, onSort }), [sort, onSort]);
}
