import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useSegments } from "expo-router";
import { useEffect, useLayoutEffect, useState } from "react";
import { tabGroupOf } from "./tab-route.js";

export function usePlaceStanding(): IosTab {
  const here = iosTabOfGroup(tabGroupOf(useSegments()));
  const [kept, keep] = useState(here);

  useEffect(() => {
    if (here !== undefined) keep(here);
  }, [here]);

  return here ?? kept ?? IOS_TAB.TASKS;
}

const LIST_ASIDE: ReadonlySet<IosTab> = new Set([
  IOS_TAB.TASKS,
  IOS_TAB.AUTOMATIONS,
  IOS_TAB.AGENTS,
]);

export function listStandsAside(place: IosTab | undefined): boolean {
  return place !== undefined && LIST_ASIDE.has(place);
}

const listAside = heldValue(listStandsAside(IOS_TAB.TASKS));

export function ListAsideKeeper(): null {
  const aside = listStandsAside(usePlaceStanding());
  useLayoutEffect(() => listAside.set(aside), [aside]);

  return null;
}

export function useListStandsAside(): boolean {
  return useHeldValue(listAside);
}
