import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import {
  createStandardRouterNavigator,
  type NavigationAction,
  type NavigatorContentProps,
  type RouterFactory,
  TabRouter,
  type TabRouterOptions,
} from "expo-router";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { Screen, ScreenContainer } from "react-native-screens";
import { placesUnmounted, preloadPlace } from "./places-model.js";

type PlacesState = ReturnType<ReturnType<typeof TabRouter>["getStateForDeclaredRoutes"]>;

type PlacesPreload = {
  readonly unmounted: readonly string[];
  readonly preload: (name: string) => void;
};

const ACTIVITY_STATE = { DETACHED: 0, IN_FRONT: 2 } as const;

const styles = StyleSheet.create({
  places: { flex: 1 },
  place: StyleSheet.absoluteFill,
});

function KeptPlacesContent({
  state,
  descriptors,
  unmounted,
  preload,
}: NavigatorContentProps<object, Record<never, never>, object, PlacesPreload>) {
  const front = state.routes[state.index]?.key;
  const switches = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;

  useEffect(() => {
    if (!switches) return;

    for (const name of unmounted) preload(name);
  }, [switches, unmounted, preload]);

  return (
    <ScreenContainer enabled hasTwoStates style={styles.places}>
      {state.routes.map((route) => (
        <Screen
          key={route.key}
          enabled
          freezeOnBlur={false}
          activityState={route.key === front ? ACTIVITY_STATE.IN_FRONT : ACTIVITY_STATE.DETACHED}
          style={styles.place}
        >
          {descriptors[route.key]?.render()}
        </Screen>
      ))}
    </ScreenContainer>
  );
}

// SAFETY: a tab router answers every action it does not know as unhandled, so it takes any navigation action its navigator dispatches.
const placesRouter = TabRouter as RouterFactory<PlacesState, NavigationAction, TabRouterOptions>;

export const KeptPlaces = createStandardRouterNavigator(KeptPlacesContent, placesRouter, {
  createProps: ({ state, dispatch }): PlacesPreload => ({
    unmounted: placesUnmounted(state),
    preload: (name) => dispatch(preloadPlace(name)),
  }),
});
