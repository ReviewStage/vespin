import { LIST_READ, type ListRead, listRead } from "@repo/features/list-read-model";
import type { AppStateSnapshot } from "@repo/host/app-state";

import { useAppState } from "../host/use-app-state.js";

function selectListRead(state: AppStateSnapshot): ListRead {
  return listRead(state.tasks);
}

export function useListRead(): ListRead {
  const read = useAppState(selectListRead) ?? LIST_READ.READING;

  return read;
}
