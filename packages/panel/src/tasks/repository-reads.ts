/**
 * repository-reads.ts -- a page's source, as a page's tab asks it.
 *
 * The read is a `queryOptions` factory keyed by its root and the ids it
 * reads by, its `queryFn` the act, answered at once where it fails and never
 * tried again on its own, so a failed read shows as one and waits for its
 * Retry. A read the service did not answer throws `SourceUnread`, so it
 * stands as the query's error rather than as data, and only a source that
 * landed is ever held.
 */

import type { PagePlace } from "@repo/features/page-wire";
import type { TasksPageSourceAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

/** A page source the service did not answer, as its query's error. */
class SourceUnread extends Error {
  constructor() {
    super("The service did not answer this page's source.");
  }
}

/** A page source's lines as read, a failure thrown as `SourceUnread`. */
function landedSource(answer: TasksPageSourceAnswer) {
  if ("failure" in answer) throw new SourceUnread();

  return answer;
}

/** Every page source a page's tab read, of every version, which its Reload forgets. */
export function pageSourcesKey(place: PagePlace, pageId: string) {
  return [
    QUERY_ROOT.PAGE_SOURCE,
    "taskId" in place ? place.taskId : null,
    "agentId" in place ? place.agentId : null,
    pageId,
  ] as const;
}

/**
 * One version's source, colored as HTML: a version's source never changes,
 * so it is held until Reload forgets it; a read that failed stands as one
 * until Retry, even across the tab drawn again.
 */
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
