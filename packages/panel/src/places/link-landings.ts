import type { ReadLink } from "@repo/features/link-grammar";
import { type HistoryLocation, type RouterHistory, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { landedLinkOf } from "./link-places.js";
import { useHistoryReading } from "./routed-places.js";
import { savesStep } from "./window-steps.js";

function landingAt(history: RouterHistory): HistoryLocation | undefined {
  return savesStep(history.location) ? undefined : history.location;
}

export function useLinkDestinationLandings(open: (link: ReadLink) => void): void {
  const router = useRouter();

  const location = useHistoryReading(landingAt);

  const landed = useRef<HistoryLocation | undefined>(undefined);

  useEffect(() => {
    if (location === undefined || landed.current === location) return;
    landed.current = location;
    const routed = landedLinkOf(router, location);

    if (routed !== undefined) open(routed.link);
  }, [router, location, open]);
}
