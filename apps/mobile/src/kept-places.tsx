import {
  createStandardRouterNavigator,
  type NavigationAction,
  type NavigatorContentProps,
  type RouterFactory,
  TabRouter,
  type TabRouterOptions,
} from "expo-router";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { Screen, ScreenContainer } from "react-native-screens";

type PlacesState = ReturnType<ReturnType<typeof TabRouter>["getStateForDeclaredRoutes"]>;

const ACTIVITY_STATE = { DETACHED: 0, IN_FRONT: 2 } as const;

const styles = StyleSheet.create({
  places: { flex: 1 },
  place: StyleSheet.absoluteFill,
});

function KeptPlacesContent({ state, descriptors }: NavigatorContentProps<object>) {
  const front = state.routes[state.index]?.key;
  const [reached, reach] = useState<ReadonlySet<string>>(() => new Set());

  if (front !== undefined && !reached.has(front)) reach(new Set([...reached, front]));

  return (
    <ScreenContainer enabled hasTwoStates style={styles.places}>
      {state.routes
        .filter((route) => route.key === front || reached.has(route.key))
        .map((route) => (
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

export const KeptPlaces = createStandardRouterNavigator(KeptPlacesContent, placesRouter);
