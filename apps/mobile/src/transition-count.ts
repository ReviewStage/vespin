import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import type { Stack } from "expo-router";
import { type ComponentProps, useEffect, useMemo } from "react";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";
import { transitionWatch } from "./transition-watch.js";

type TransitionProps = Required<
  Pick<ComponentProps<typeof Stack>, "screenListeners" | "unstable_nativeProps">
>;

export function useTransitionCount(sheets: ReadonlySet<string>): TransitionProps {
  const count = useHostCount();

  const transitions = useMemo(
    () =>
      transitionWatch(sheets, (transition) =>
        count(PRODUCT_SURFACE_EVENT.SCREEN_TRANSITION, { ...transition, ...APP_BUILD }),
      ),
    [count, sheets],
  );

  useEffect(() => transitions.watch(), [transitions]);

  return useMemo(
    () => ({
      screenListeners: ({ navigation }) => ({
        transitionStart: (event) =>
          transitions.started(event.target, event.data.closing, navigation.getState()),
        transitionEnd: (event) => transitions.ended(event.target, event.data.closing),
        gestureCancel: (event) => transitions.gestureCanceled(event.target),
        state: (event) => transitions.routesChanged(event.data.state),
      }),
      unstable_nativeProps: { onFinishTransitioning: transitions.stackSettled },
    }),
    [transitions],
  );
}
