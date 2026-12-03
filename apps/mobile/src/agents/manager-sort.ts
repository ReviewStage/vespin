import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { DEFAULT_MANAGER_SORT, type ManagerSort } from "@repo/features/workspace-managers-model";
import { Option } from "effect";
import { useViewChoice } from "../view-choices.js";

const SORT_REFUSED = "Couldn't change how Managers are sorted.";

export interface ManagerSortControl {
  readonly sort: ManagerSort;
  readonly onSort: (sort: ManagerSort) => void;
}

export function useManagerSort(
  workspaceId: string | undefined,
  fallback: ManagerSort = DEFAULT_MANAGER_SORT,
): ManagerSortControl {
  const { value, choose } = useViewChoice(VIEW_CHOICE_KEY.MANAGER_SORT, workspaceId, SORT_REFUSED);

  return { sort: Option.getOrElse(value, () => fallback), onSort: choose };
}
