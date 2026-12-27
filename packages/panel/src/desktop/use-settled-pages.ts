import {
  type SettledPages,
  settledPageLive,
  settledPageWithin,
  settledPaging,
  tasksSettledPageAsk,
} from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useMemo, useState } from "react";
import { askAct } from "../act.js";
import { settledRunQuery, useHeld } from "../live-reads.js";

export interface UseSettledPages {
  readonly pages: SettledPages;
  readonly onRetry: (() => void) | undefined;
}

export function useSettledPages(
  workspaceId: string | undefined,
  millis: number | undefined,
): UseSettledPages {
  const shown = millis !== undefined;
  const reach = millis ?? 0;
  const [failed, setFailed] = useState(false);

  const paging = useMemo(
    () =>
      settledPaging(
        tasksSettledPageAsk((page) => askAct(ACT_KIND.TASKS_SETTLED_PAGE, page), reach),
        setFailed,
        settledPageLive,
      ),
    [reach],
  );

  useEffect(() => {
    paging.show(shown ? workspaceId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);
  const run = useHeld(settledRunQuery(shown ? workspaceId : undefined));
  const more = "value" in run ? settledPageWithin(run.value.next, reach) : undefined;

  useEffect(() => {
    if (shown && workspaceId !== undefined && more !== undefined) paging.more(workspaceId, more);
  }, [paging, shown, workspaceId, more]);

  return { pages: paging, onRetry: failed ? paging.retry : undefined };
}
