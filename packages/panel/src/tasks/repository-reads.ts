import type { PagePlace } from "@repo/features/page-wire";
import type { TasksPageSourceAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

class SourceUnread extends Error {
  constructor() {
    super("The service did not answer this page's source.");
  }
}

function landedSource(answer: TasksPageSourceAnswer) {
  if ("failure" in answer) throw new SourceUnread();

  return answer;
}

export function pageSourcesKey(place: PagePlace, pageId: string) {
  return [
    QUERY_ROOT.PAGE_SOURCE,
    "taskId" in place ? place.taskId : null,
    "agentId" in place ? place.agentId : null,
    pageId,
  ] as const;
}

export function pageSourceQueryOptions(place: PagePlace, pageId: string, version: number) {
  return queryOptions({
    queryKey: [...pageSourcesKey(place, pageId), version],
    queryFn: () =>
      askAct(ACT_KIND.TASKS_PAGE_SOURCE, { ...place, pageId, version }).then(landedSource),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    retryOnMount: false,
  });
}
