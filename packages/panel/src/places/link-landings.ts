import type { ReadLink } from "@repo/features/link-grammar";
import { type HistoryLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { landedLinkOf } from "./link-places.js";
import { savesStep } from "./window-steps.js";

export function useLinkDestinationLandings(open: (link: ReadLink) => void): void {
  const router = useRouter();
  const { history } = router;

  const location = useSyncExternalStore(history.subscribe, () =>
    savesStep(history.location) ? undefined : history.location,
  );

  const landed = useRef<HistoryLocation | undefined>(undefined);

  useEffect(() => {
    if (location === undefined || landed.current === location) return;
    landed.current = location;
    const routed = landedLinkOf(router, location);

    if (routed !== undefined) open(routed.link);
  }, [router, location, open]);
}
