import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import { useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useInboxShown } from "./inbox/inbox-shown.js";
import { useInboxFeedOn } from "./inbox/use-inbox-feed.js";
import { tabGroupOf } from "./tab-route.js";

export function usePlaceStanding(): IosTab {
  const here = iosTabOfGroup(tabGroupOf(useSegments()));
  const landing = useInboxShown() ? IOS_TAB.INBOX : IOS_TAB.TASKS;
  const [kept, keep] = useState(here);

  useEffect(() => {
    if (here !== undefined) keep(here);
  }, [here]);

  return here ?? kept ?? landing;
}

export function useFeedStandsAlone(): boolean {
  const place = usePlaceStanding();
  const feedOn = useInboxFeedOn();

  return place === IOS_TAB.INBOX && feedOn;
}
