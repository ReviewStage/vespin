import {
  SheetFitContext,
  type SheetFitGeometry,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useNavigation } from "expo-router";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { IntegrationsProvider } from "../../../integrations/use-integrations-page.js";
import { SETTINGS_SCREEN } from "../../../settings-routes.js";
import { useGroupedPageOptions } from "../../../sheet-stack.js";
import { deduplicatePushRouter } from "../../../stack-router.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export const unstable_settings = { anchor: "index" };

const TALLEST_SHEET_SHARE = 0.8;

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

type FitReport = (routeKey: string, geometry: SheetFitGeometry | undefined) => void;

function FitReporter({
  routeKey,
  report,
  children,
}: {
  readonly routeKey: string;
  readonly report: FitReport;
  readonly children: ReactElement;
}) {
  const reportHere = useCallback(
    (geometry: SheetFitGeometry | undefined) => report(routeKey, geometry),
    [report, routeKey],
  );

  return <SheetFitContext.Provider value={reportHere}>{children}</SheetFitContext.Provider>;
}

function useFittedHeight(regular: boolean) {
  const tallest = Math.round(useWindowDimensions().height * TALLEST_SHEET_SHARE);
  const navigation = useNavigation();
  const [fitted, setFitted] = useState<number | undefined>(undefined);
  const laidOut = useRef(0);
  const needs = useRef(new Map<string, number>());
  const focused = useRef<string | undefined>(undefined);

  const report = useCallback<FitReport>((routeKey, geometry) => {
    if (geometry === undefined) {
      needs.current.delete(routeKey);
    } else if (!Keyboard.isVisible()) {
      needs.current.set(
        routeKey,
        Math.ceil(laidOut.current - geometry.containerHeight + geometry.contentHeight),
      );
    }

    if (routeKey === focused.current) setFitted(needs.current.get(routeKey));
  }, []);

  const focus = useCallback((routeKey: string | undefined) => {
    focused.current = routeKey;
    const need = routeKey === undefined ? undefined : needs.current.get(routeKey);

    if (need !== undefined) setFitted(need);
  }, []);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    laidOut.current = event.nativeEvent.layout.height;
  }, []);

  const height = regular ? Math.min(tallest, fitted ?? tallest) : 0;

  useEffect(() => {
    navigation.setOptions({ unstable_nativeProps: { sheetPreferredContentHeight: height } });
  }, [navigation, height]);

  return { report, focus, onLayout };
}

export default function SettingsLayout() {
  const options = useGroupedPageOptions();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const { report, focus, onLayout } = useFittedHeight(regular);

  const screenLayout = useCallback(
    ({
      route,
      children,
    }: {
      readonly route: { readonly key: string };
      readonly children: ReactElement;
    }) => (
      <FitReporter routeKey={route.key} report={report}>
        {children}
      </FitReporter>
    ),
    [report],
  );

  return (
    <IntegrationsProvider>
      <View style={styles.fill} onLayout={onLayout}>
        <Stack
          UNSTABLE_router={deduplicatePushRouter}
          {...(regular ? { screenLayout } : {})}
          screenListeners={{ focus: (event) => focus(event.target) }}
          screenOptions={options}
        >
          {Object.values(SETTINGS_SCREEN).map(({ name, title }) => (
            <Stack.Screen
              key={name}
              name={name}
              {...(title === undefined ? {} : { options: { title } })}
            />
          ))}
        </Stack>
      </View>
    </IntegrationsProvider>
  );
}
