import { selectInboxReader, selectInboxStanding } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding, standingHolds } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

type HoldingStanding = typeof HELD_STANDING.KEPT | typeof HELD_STANDING.LIVE;

interface Drawn {
  readonly readerId: string | undefined;
  readonly standing: HoldingStanding;
}

export function useInboxStanding(read: boolean): HeldStanding {
  const { data: told = HELD_STANDING.NEVER } = useQuery({
    ...appStateQuery,
    select: selectInboxStanding,
  });

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const now = standingHolds(told) && !read ? HELD_STANDING.NEVER : told;

  const [drawn, setDrawn] = useState<Drawn | undefined>(() =>
    standingHolds(now) ? { readerId, standing: now } : undefined,
  );

  if (standingHolds(now) && (drawn?.standing !== now || drawn.readerId !== readerId))
    setDrawn({ readerId, standing: now });

  return !standingHolds(now) && drawn !== undefined && drawn.readerId === readerId
    ? drawn.standing
    : now;
}
