import { inboxOlderPageAsk } from "@repo/features/inbox-older-pages";
import { type SettledPageAsk, settledPaging } from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useMemo, useState } from "react";
import { askAct } from "../act.js";

export interface InboxOlderPages {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly onDrawn: (drawsAny: boolean) => void;
  readonly reading: boolean;
  readonly onRetry: (() => void) | undefined;
}

const PAGE_OUT = {
  NEWEST: "newest",
  OLDER: "older",
} as const;

type PageOut = (typeof PAGE_OUT)[keyof typeof PAGE_OUT];

export function useInboxOlderPages(
  accountId: string | undefined,
  shown: boolean,
  drawsOlder: boolean,
): InboxOlderPages {
  const [out, setOut] = useState<PageOut | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  const [paging] = useState(() => {
    const ask = inboxOlderPageAsk((page) => askAct(ACT_KIND.AGENTS_INBOX_OLDER_PAGE, page));

    const watched: SettledPageAsk<string> = (scope, before) => {
      setOut(before === undefined ? PAGE_OUT.NEWEST : PAGE_OUT.OLDER);

      return ask(scope, before).finally(() => setOut(undefined));
    };

    return settledPaging(watched, setFailed);
  });

  useEffect(() => {
    paging.show(shown ? accountId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);

  const reading = out === PAGE_OUT.OLDER || (out === PAGE_OUT.NEWEST && !drawsOlder);

  return useMemo(
    () => ({
      onAtEnd: paging.onRunEnd,
      onDrawn: paging.onDrawn,
      reading,
      onRetry: failed ? paging.retry : undefined,
    }),
    [paging, reading, failed],
  );
}
