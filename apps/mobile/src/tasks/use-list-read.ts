import { LIST_READ, type ListRead, listRead } from "@repo/features/list-read-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";

function selectListRead(state: AppStateSnapshot): ListRead {
  return listRead(state.tasks);
}

export function useListRead(): ListRead {
  const { data: read = LIST_READ.READING } = useQuery({
    ...appStateQuery,
    select: selectListRead,
  });

  return read;
}
