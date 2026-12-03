/**
 * use-inbox-older-pages.ts -- the window's Inbox's reads of the account's settled items older than its feed holds, a page at a time, from the service into the host, while All is shown.
 *
 * The paging itself is the one every client's list reads by
 * (`@repo/features/settled-paging`, over `inbox-older-pages.ts`'s ask):
 * this hands it the window's act port and tells it, each draw, the account
 * whose All is shown, or none while another view, a narrowed task, or no
 * Inbox is, so All shown anew reads from the newest page. The page lands on
 * app state (`LIVE_READ.INBOX_OLDER`), never here; the list's last run tells
 * the paging as it comes to its end (`onAtEnd`), and the list whether it
 * draws any row (`onDrawn`), since a list drawing none has no end to come
 * to. Where a page fails to read it hands the list its Try again
 * (`onRetry`). Beside the paging it
 * keeps whether a page is out, which the list's end draws a placeholder row
 * for while the next page is read, and whether the last was read. Note that
 * a newest page read again over older rows the list already draws, as All
 * draws those a launch before kept behind Instant surfaces, lays no row at
 * the list's end, so it draws no placeholder (`drawsOlder`).
 */

import { inboxOlderPageAsk } from "@repo/features/inbox-older-pages";
import { type SettledPageAsk, settledPaging } from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useMemo, useState } from "react";
import { askAct } from "../act.js";

/** What All's list reads of the paging: the door its end tells, the door told whether it draws any row, and whether a page is out now. */
export interface InboxOlderPages {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly onDrawn: (drawsAny: boolean) => void;
  readonly reading: boolean;
  /** Where the last page failed to read, its Try again; none while it did not. */
  readonly onRetry: (() => void) | undefined;
}

/** Which page is out: the newest, or one below a cursor. */
const PAGE_OUT = {
  NEWEST: "newest",
  OLDER: "older",
} as const;

type PageOut = (typeof PAGE_OUT)[keyof typeof PAGE_OUT];

/** The pages read of the account's older Inbox items while `shown` for `accountId`, and what All's list reads of them; a newest page read over the older rows the list draws, where `drawsOlder`, counted as no page out; a failed page is said, with Try again, only where `retryable`, which the account-wide Instant surfaces check gives, since All lists every workspace's items. */
export function useInboxOlderPages(
  accountId: string | undefined,
  shown: boolean,
  drawsOlder = false,
  retryable = false,
): InboxOlderPages {
  const [out, setOut] = useState<PageOut | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  // Note that the ask is watched rather than the paging, which alone says when a page is asked, so the row drawn while one is out follows the very asks it makes.
  const [paging] = useState(() => {
    const ask = inboxOlderPageAsk((page) => askAct(ACT_KIND.AGENTS_INBOX_OLDER_PAGE, page));

    const watched: SettledPageAsk<string> = (scope, before) => {
      setOut(before === undefined ? PAGE_OUT.NEWEST : PAGE_OUT.OLDER);

      return ask(scope, before).finally(() => setOut(undefined));
    };

    return settledPaging(watched, setFailed);
  });

  // Note that All shown anew reads from its newest page, and All let go stops paging.
  useEffect(() => {
    paging.show(shown ? accountId : undefined);
  });

  // Note that a list let go stops paging, so an answer landing after it reads no page more.
  useEffect(() => () => paging.show(undefined), [paging]);

  const reading = out === PAGE_OUT.OLDER || (out === PAGE_OUT.NEWEST && !drawsOlder);

  return useMemo(
    () => ({
      onAtEnd: paging.onRunEnd,
      onDrawn: paging.onDrawn,
      reading,
      onRetry: retryable && failed ? paging.retry : undefined,
    }),
    [paging, reading, failed, retryable],
  );
}
