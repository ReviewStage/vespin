import { SURFACE_FAMILY, SURFACE_KIND, SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { appStateQuery } from "../use-app-state.js";
import { selectInboxStored } from "./use-inbox-items.js";

export interface InboxOpenSlot {
  opening: SurfaceOpening | undefined;
  settled: boolean;
}

interface InboxOpenDrawn {
  readonly slot: InboxOpenSlot;
  readonly shown: boolean;
  readonly landed: boolean;
  readonly waiting: boolean;
  readonly rows: number;
  readonly subject: string;
}

export function inboxOpenSlot(): InboxOpenSlot {
  return { opening: undefined, settled: false };
}

export function useInboxOpenSpan({
  slot,
  shown,
  landed,
  waiting,
  rows,
  subject,
}: InboxOpenDrawn): void {
  const { data: stored } = useQuery({ ...appStateQuery, select: selectInboxStored });
  const lean = stored === true;
  const drawnNow = useRef({ lean, waiting, subject });
  drawnNow.current = { lean, waiting, subject };

  useEffect(() => {
    if (!shown || slot.settled || slot.opening !== undefined) return;
    const drawn = drawnNow.current;

    slot.opening = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.MESSAGES,
        kind: SURFACE_KIND.INBOX,
        heldSome: drawn.lean || !drawn.waiting,
        heldNewest: drawn.lean,
        placeholder: drawn.waiting ? SURFACE_PLACEHOLDER.SKELETON : SURFACE_PLACEHOLDER.NONE,
        switched: drawn.lean,
      },
      drawn.subject,
    );
  }, [slot, shown]);

  useEffect(() => {
    const standing = slot.opening;

    if (standing === undefined || slot.settled) return;

    if (!shown) {
      slot.settled = true;

      return;
    }

    if (!landed) return;
    slot.settled = true;
    endSurfaceOpen({ ...standing, start: { ...standing.start, switched: lean } }, rows);
  }, [slot, shown, landed, lean, rows]);
}
