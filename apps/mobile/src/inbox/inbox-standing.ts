// inbox-standing.ts -- where the Inbox a list draws stands, as a held read: kept, live, or never read, held at what it drew once it drew anything.

import { selectInboxReader, selectInboxStanding } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding, standingHolds } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

/** A standing that holds rows to draw, kept or live. */
type HoldingStanding = typeof HELD_STANDING.KEPT | typeof HELD_STANDING.LIVE;

/** What a list last drew rows from, for the reader it drew them for. */
interface Drawn {
  readonly readerId: string | undefined;
  readonly standing: HoldingStanding;
}

/**
 * Where the Inbox a list draws stands (`selectInboxStanding`), never read
 * until the list's own rows are read too (`read`), since the host tells the
 * kept Inbox before its rows load from disk. Note that once the list drew
 * rows for the reader, kept or live, it stands so from then on, as Slack's
 * list never drops back to loading over what it showed: the service's
 * answer landing before the task list does reads as never read for a
 * moment (`selectInboxStanding`), and a list that drew none would draw a
 * spinner over the empty Inbox it just drew.
 */
export function useInboxStanding(read: boolean): HeldStanding {
  const { data: told = HELD_STANDING.NEVER } = useQuery({
    ...appStateQuery,
    select: selectInboxStanding,
  });

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const [drawn, setDrawn] = useState<Drawn | undefined>(undefined);
  const now = standingHolds(told) && !read ? HELD_STANDING.NEVER : told;

  // Note that what was drawn is kept in state set while rendering, React's own way of holding a value from an earlier render, as `useWindow` holds its last rows.
  if (standingHolds(now) && (drawn?.standing !== now || drawn.readerId !== readerId))
    setDrawn({ readerId, standing: now });

  return !standingHolds(now) && drawn !== undefined && drawn.readerId === readerId
    ? drawn.standing
    : now;
}
