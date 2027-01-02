import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { useEffect, useRef } from "react";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type FirstDraw,
  noteSurfaceOpenedInPlace,
  type SurfaceOpening,
} from "./surface-open-span.js";

const FAMILY_OF_KIND = {
  [SURFACE_KIND.SETTINGS]: SURFACE_FAMILY.WORKSPACE,
  [SURFACE_KIND.ADMIN]: SURFACE_FAMILY.WORKSPACE,
  [SURFACE_KIND.COMMAND_PALETTE]: SURFACE_FAMILY.WORKSPACE,
  [SURFACE_KIND.AUTOMATIONS]: SURFACE_FAMILY.AUTOMATIONS,
  [SURFACE_KIND.CHANGES]: SURFACE_FAMILY.REPOSITORIES,
  [SURFACE_KIND.PULL_REQUEST]: SURFACE_FAMILY.REPOSITORIES,
  [SURFACE_KIND.TERMINAL]: SURFACE_FAMILY.TASKS,
  [SURFACE_KIND.INBOX_ITEM]: SURFACE_FAMILY.MESSAGES,
} as const;

interface SurfaceDrawn {
  readonly kind: keyof typeof FAMILY_OF_KIND;
  readonly subject: string | undefined;
  readonly shown: boolean;
  readonly first: FirstDraw | undefined;
  readonly failed?: boolean | undefined;
  readonly rows: number;
}

export function firstDrawOf(standing: HeldStanding): FirstDraw | undefined {
  if (standing === HELD_STANDING.LIVE) return FIRST_DRAW.LIVE;

  return standing === HELD_STANDING.KEPT ? FIRST_DRAW.KEPT : undefined;
}

export function useSurfaceOpenSpan(surface: SurfaceDrawn): void {
  const { kind, subject, shown, first, failed = false, rows } = surface;
  const page = useKeptShown();
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const drawnNow = useRef({ first, rows });
  drawnNow.current = { first, rows };

  useEffect(() => {
    if (!shown || subject === undefined) return;

    return whileKeptShown(page, () => {
      const drawn = drawnNow.current;
      const some = drawn.first !== undefined;
      noteSurfaceOpenedInPlace();

      const begun = beginSurfaceOpen(
        {
          family: FAMILY_OF_KIND[kind],
          kind,
          switched: true,
          heldSome: some,
          heldNewest: some && drawn.first !== FIRST_DRAW.KEPT,
        },
        subject,
      );

      if (begun !== undefined && some) {
        endSurfaceOpen(begun, drawn.rows);

        return undefined;
      }

      opening.current = begun;

      return () => {
        opening.current = undefined;
      };
    });
  }, [kind, subject, shown, page]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || (first === undefined && !failed)) return;
    opening.current = undefined;

    if (first !== undefined) endSurfaceOpen(begun, rows, first);
  }, [kind, subject, shown, first, failed, rows]);
}
