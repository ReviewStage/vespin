// place-standing.ts -- the place an iPad's sidebar has standing, and whether the Inbox feed stands alone in its page column, for the root split view and the bars over that column.

import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import type { BarAction } from "@repo/ui-native";
import { useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useInboxFeedOn } from "./inbox/use-inbox-feed.js";
import { useShowSidebarAct } from "./split-columns.js";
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
 * Whether the Inbox feed stands alone in an iPad's page column beside the
 * sidebar (`InboxFeedPage`): its place standing, or standing last under a
 * sheet, with the feed on (`EXPERIMENT.INBOX_FEED`), so the root split view
 * stands its middle column aside at no width while it does.
 */
export function useFeedStandsAlone(): boolean {
  const place = usePlaceStanding();
  const feedOn = useInboxFeedOn();

  return place === IOS_TAB.INBOX && feedOn;
}

/**
 * Show Sidebar for every page pushed over an iPad's Activity feed while the
 * sidebar is folded, as the feed's own bar leads with it (`InboxFeedPage`),
 * since the list column, whose bar holds it beside any other place's pages,
 * stands at no width beside the feed; none elsewhere. A page whose own
 * leading items replace the stack's, such as Select mode's Select all,
 * leads with it itself.
 */
export function useFeedPagesLead(): BarAction | undefined {
  const showSidebar = useShowSidebarAct();
  const feedAlone = useFeedStandsAlone();

  return feedAlone ? showSidebar : undefined;
}
