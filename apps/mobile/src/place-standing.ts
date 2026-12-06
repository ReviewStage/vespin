import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import { useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useInboxShown } from "./inbox/inbox-shown.js";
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

const LIST_ASIDE: ReadonlySet<IosTab> = new Set([
  IOS_TAB.INBOX,
  IOS_TAB.TASKS,
  IOS_TAB.AUTOMATIONS,
  IOS_TAB.AGENTS,
]);

export function listStandsAside(place: IosTab | undefined): boolean {
  return place !== undefined && LIST_ASIDE.has(place);
}

export function useListStandsAside(): boolean {
  return listStandsAside(usePlaceStanding());
}
