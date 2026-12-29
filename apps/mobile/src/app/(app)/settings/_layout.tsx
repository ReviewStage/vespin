import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { HOST_CONNECT_WORDS } from "@repo/features/host-connect-words";
import { ADD_MACHINE_WORDS, MACHINE_SETTINGS_WORDS } from "@repo/features/machines-settings-words";
import { PUSH_NOTIFICATIONS_TITLE } from "@repo/features/push-device-model";
import { WORKSPACE_URL_WORDS } from "@repo/features/workspace-settings-words";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  PLANS_AND_KEYS_TITLE,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
} from "@repo/settings/settings-views";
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
import { GITHUB_WORDS } from "../../../github/github-connection.js";
import { IntegrationsProvider } from "../../../integrations/use-integrations-page.js";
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
          <Stack.Screen name="index" options={{ title: "Settings" }} />
          <Stack.Screen
            name="account"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ACCOUNT] }}
          />
          <Stack.Screen
            name="preferences"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.PREFERENCES] }}
          />
          <Stack.Screen name="git" options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.GIT] }} />
          <Stack.Screen
            name="workspace"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.WORKSPACE] }}
          />
          <Stack.Screen name="workspace-url" options={{ title: WORKSPACE_URL_WORDS.LABEL }} />
          <Stack.Screen
            name="billing"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.BILLING] }}
          />
          <Stack.Screen name="member" />
          <Stack.Screen name="invitation" />
          <Stack.Screen name="workspace-service" />
          <Stack.Screen name="github" options={{ title: GITHUB_WORDS.NAME }} />
          <Stack.Screen name="github-account" />
          <Stack.Screen name="github-repositories" options={{ title: GITHUB_WORDS.REPOSITORIES }} />
          <Stack.Screen name="notifications" options={{ title: PUSH_NOTIFICATIONS_TITLE }} />
          <Stack.Screen
            name="agents"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.AGENTS] }}
          />
          <Stack.Screen name="plans-and-keys" options={{ title: PLANS_AND_KEYS_TITLE }} />
          <Stack.Screen
            name="workspace-api-keys"
            options={{ title: SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].label }}
          />
          <Stack.Screen name="voice" />
          <Stack.Screen
            name="connected-accounts"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.CONNECTED_ACCOUNTS] }}
          />
          <Stack.Screen name="integration" />
          <Stack.Screen name="custom-mcp-server" />
          <Stack.Screen
            name="machines"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.HOSTS] }}
          />
          <Stack.Screen name="machine" />
          <Stack.Screen
            name="machine-apps"
            options={{ title: MACHINE_SETTINGS_WORDS.ALLOWED_APPS }}
          />
          <Stack.Screen name="machine-add" options={{ title: ADD_MACHINE_WORDS.TITLE }} />
          <Stack.Screen name="machine-connect" options={{ title: HOST_CONNECT_WORDS.TITLE }} />
          <Stack.Screen
            name="skills"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.SKILLS] }}
          />
          <Stack.Screen name="skill" />
          <Stack.Screen name="skill-edit" />
          <Stack.Screen name="mcp" options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MCP] }} />
          <Stack.Screen name="mcp-app" />
          <Stack.Screen name="mcp-connect" />
          <Stack.Screen
            name="cloud-environment"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ENVIRONMENT] }}
          />
          <Stack.Screen name="script" />
          <Stack.Screen name="variable" />
          <Stack.Screen
            name="memory"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MEMORY] }}
          />
          <Stack.Screen name="memory-edit" />
          <Stack.Screen
            name="experimental"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.EXPERIMENTAL] }}
          />
          <Stack.Screen
            name="about"
            options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ABOUT] }}
          />
          <Stack.Screen name="feedback" options={{ title: FEEDBACK_WORDS.TITLE }} />
        </Stack>
      </View>
    </IntegrationsProvider>
  );
}
