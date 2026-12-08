import {
  type SettledPages,
  settledPaging,
  tasksSettledPageAsk,
} from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";
import { settledRunQuery, useHeld } from "../live-reads.js";

export interface UseSettledPages {
  readonly pages: SettledPages;
  readonly onRetry: (() => void) | undefined;
}

export function useSettledPages(workspaceId: string | undefined, shown: boolean): UseSettledPages {
  const [failed, setFailed] = useState(false);

  const [paging] = useState(() =>
    settledPaging(
      tasksSettledPageAsk((page) => askAct(ACT_KIND.TASKS_SETTLED_PAGE, page)),
      setFailed,
    ),
  );

  useEffect(() => {
    paging.show(shown ? workspaceId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);
  const run = useHeld(settledRunQuery(shown ? workspaceId : undefined));
  const more = "value" in run ? run.value.next : undefined;

  useEffect(() => {
    if (shown && workspaceId !== undefined && more !== undefined) paging.more(workspaceId, more);
  }, [paging, shown, workspaceId, more]);

  return { pages: paging, onRetry: failed ? paging.retry : undefined };
}
