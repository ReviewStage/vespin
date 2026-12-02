import {
  type SettledPages,
  settledPaging,
  tasksSettledPageAsk,
} from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";

export function useSettledPages(workspaceId: string | undefined, shown: boolean): SettledPages {
  const [paging] = useState(() =>
    settledPaging(tasksSettledPageAsk((page) => askAct(ACT_KIND.TASKS_SETTLED_PAGE, page))),
  );

  useEffect(() => {
    paging.show(shown ? workspaceId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);

  return paging;
}
