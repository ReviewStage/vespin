import { SURFACE_FAMILY, SURFACE_KIND, SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { appStateQuery } from "../use-app-state.js";
import { selectInboxStored } from "./use-inbox-items.js";

interface InboxOpenDrawn {
  readonly shown: boolean;
  readonly landed: boolean;
  readonly rows: number;
  readonly subject: string;
}

export function useInboxOpenSpan({ shown, landed, rows, subject }: InboxOpenDrawn): void {
  const { data: stored } = useQuery({ ...appStateQuery, select: selectInboxStored });
  const lean = stored === true;
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const ended = useRef(false);
  const drawnNow = useRef({ lean, landed, rows, subject });
  drawnNow.current = { lean, landed, rows, subject };

  useEffect(() => {
    if (!shown || opening.current !== undefined) return;
    const drawn = drawnNow.current;
    const heldSome = drawn.landed || drawn.rows > 0;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.MESSAGES,
        kind: SURFACE_KIND.INBOX,
        heldSome: drawn.lean || heldSome,
        heldNewest: drawn.lean,
        placeholder: heldSome ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SKELETON,
        switched: drawn.lean,
      },
      drawn.subject,
    );
  }, [shown]);

  useEffect(() => {
    const standing = opening.current;

    if (standing === undefined || ended.current || !landed) return;
    ended.current = true;
    endSurfaceOpen(standing, rows);
  }, [landed, rows, shown]);
}
