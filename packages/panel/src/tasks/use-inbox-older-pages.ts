import { inboxOlderPageAsk } from "@repo/features/inbox-older-pages";
import { settledPaging } from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";

export interface InboxOlderPages {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly onRetry: (() => void) | undefined;
  readonly landed: number;
}

export function useInboxOlderPages(readerId: string | undefined, shown: boolean): InboxOlderPages {
  const [failed, setFailed] = useState(false);
  const [landed, setLanded] = useState(0);

  const [paging] = useState(() => {
    const ask = inboxOlderPageAsk((page) => askAct(ACT_KIND.AGENTS_INBOX_OLDER_PAGE, page));

    return settledPaging<string>(
      (scope, before) =>
        ask(scope, before).then((answer) => {
          if (!("failure" in answer)) setLanded((count) => count + 1);

          return answer;
        }),
      setFailed,
    );
  });

  useEffect(() => {
    paging.show(shown ? readerId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);

  return { onAtEnd: paging.onRunEnd, onRetry: failed ? paging.retry : undefined, landed };
}
