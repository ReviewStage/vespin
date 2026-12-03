import { inboxOlderPageAsk } from "@repo/features/inbox-older-pages";
import { type SettledPageAsk, settledPaging } from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useMemo, useState } from "react";
import { useHostActs } from "../host/host-provider.js";

export interface InboxOlderPages {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly onDrawn: (drawsAny: boolean) => void;
  readonly reading: boolean;
}

/** Which page is out: the newest, or one below a cursor. */
const PAGE_OUT = {
  NEWEST: "newest",
  OLDER: "older",
} as const;

type PageOut = (typeof PAGE_OUT)[keyof typeof PAGE_OUT];

/** The pages read while `shown`; a newest page read over older rows the list already draws (`drawsOlder`) counts as no page out, as the panel's does. */
export function useInboxOlderPages(
  accountId: string | undefined,
  shown: boolean,
  drawsOlder = false,
): InboxOlderPages {
  const acts = useHostActs();
  const [out, setOut] = useState<PageOut | undefined>(undefined);

  const [paged] = useState(() => {
    const ask = inboxOlderPageAsk((page) => acts[ACT_KIND.AGENTS_INBOX_OLDER_PAGE](page));
    let failed = false;
    let asked = 0;

    const watched: SettledPageAsk<string> = (scope, before) => {
      asked += 1;
      const ours = asked;
      setOut(before === undefined ? PAGE_OUT.NEWEST : PAGE_OUT.OLDER);

      const settle = (refused: boolean) => {
        if (ours !== asked) return;
        failed = refused;
        setOut(undefined);
      };

      return ask(scope, before).then(
        (answer) => {
          settle("failure" in answer);

          return answer;
        },
        (cause: unknown) => {
          settle(true);

          throw cause;
        },
      );
    };

    const paging = settledPaging(watched);

    const onAtEnd = (atEnd: boolean) => {
      if (!atEnd) failed = false;
      else if (failed) return;

      paging.onRunEnd(atEnd);
    };

    return { paging, onAtEnd };
  });

  const { paging, onAtEnd } = paged;

  useEffect(() => {
    paging.show(shown ? accountId : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);

  const reading = out === PAGE_OUT.OLDER || (out === PAGE_OUT.NEWEST && !drawsOlder);

  return useMemo(() => ({ onAtEnd, onDrawn: paging.onDrawn, reading }), [onAtEnd, paging, reading]);
}
