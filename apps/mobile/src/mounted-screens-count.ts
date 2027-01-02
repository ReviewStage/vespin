import { useNavigationContainerRef } from "expo-router";
import { useEffect } from "react";
import { keepMountedScreens, sentryMetrics } from "./crash-reports.js";
import { foregroundClock } from "./launch-state.js";
import { watchMountedScreens } from "./mounted-screens.js";

export function useMountedScreensCount(): void {
  const navigation = useNavigationContainerRef();

  useEffect(
    () =>
      watchMountedScreens({
        clock: foregroundClock,
        root: () => navigation.getRootState(),
        onMoved: (listener) => navigation.addListener("state", listener),
        keep: keepMountedScreens,
        metrics: sentryMetrics,
      }),
    [navigation],
  );
}
