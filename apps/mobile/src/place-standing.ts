// place-standing.ts -- the place an iPad's sidebar has standing, and whether its page stands alone in its page column beside the sidebar (Tasks, and the Inbox feed), for the root split view.

import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import { useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useInboxFeedOn } from "./inbox/use-inbox-feed.js";
import { tabGroupOf } from "./tab-route.js";

/**
 * The place standing, by the route's tab group; while none stands, as under
 * a sheet, the one that stood last, so the column keeps its list; the
 * Inbox turned off gives way to Tasks once its route does (`PlacesSlot`),
 * never under the sheet, whose column changing under it took it away.
 */
export function usePlaceStanding(): IosTab | undefined {
  const here = iosTabOfGroup(tabGroupOf(useSegments()));
  const [kept, keep] = useState(here);

  useEffect(() => {
    if (here !== undefined) keep(here);
  }, [here]);

  return here ?? kept;
}

/**
 * Whether a place stands its page alone in an iPad's page column beside the
 * sidebar, the root split view's list column standing aside at no width
 * while it stands: Tasks, whose tree the sidebar draws, as the desktop
 * stands a task beside its sidebar's tree (Dean's P1, Dec 1, 2026); and the
 * Inbox with its feed on (`EXPERIMENT.INBOX_FEED`), whose cards have no row
 * to open beside them. Note that it takes the place, so a pick can ask it of
 * the place it goes to before that place stands.
 */
export function listStandsAside(place: IosTab | undefined, feedOn: boolean): boolean {
  return place === IOS_TAB.TASKS || (place === IOS_TAB.INBOX && feedOn);
}

/**
 * Whether the place standing, or standing last under a sheet, stands its
 * page alone in an iPad's page column beside the sidebar
 * (`listStandsAside`), so the root split view stands its middle column
 * aside at no width while it does.
 */
export function useListStandsAside(): boolean {
  return listStandsAside(usePlaceStanding(), useInboxFeedOn());
}
