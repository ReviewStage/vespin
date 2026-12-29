import { useNavigation } from "expo-router";
import { NavigationRouteContext } from "expo-router/react-navigation";
import { type EffectCallback, use, useEffect } from "react";
import { whileStanding } from "./standing-model.js";
import { useOwnTab } from "./tab-route.js";

export function useStandingEffect(effect: EffectCallback): void {
  const navigation = useNavigation();
  const routeKey = use(NavigationRouteContext)?.key;
  const tab = useOwnTab();

  useEffect(
    () => whileStanding({ navigation, tabs: navigation.getParent(), routeKey, tab }, effect),
    [effect, navigation, routeKey, tab],
  );
}
