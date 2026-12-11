import { inboxOlderPageAsk } from "@repo/features/inbox-older-pages";
import { settledPaging } from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";

export interface InboxOlderPages {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly onRetry: (() => void) | undefined;
}

export function useInboxOlderPages(readerId: string | undefined, shown: boolean): InboxOlderPages {
  const [failed, setFailed] = useState(false);

  const [paging] = useState(() =>
    settledPaging(
      inboxOlderPageAsk((page) => askAct(ACT_KIND.AGENTS_INBOX_OLDER_PAGE, page)),
      setFailed,
    ),
  );

  useEffect(() => {
    paging.show(shown ? readerId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);

  return { onAtEnd: paging.onRunEnd, onRetry: failed ? paging.retry : undefined };
}
