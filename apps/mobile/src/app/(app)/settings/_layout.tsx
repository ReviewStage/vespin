import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { HOST_CONNECT_WORDS } from "@repo/features/host-connect-words";
import { PUSH_NOTIFICATIONS_TITLE } from "@repo/features/push-device-model";
import { SETTINGS_PAGE_TITLE, SETTINGS_VIEW } from "@repo/settings/settings-views";
import { BAR_TITLE, useBarScheme, useColors } from "@repo/ui-native";
import { Stack } from "expo-router";
import { GITHUB_WORDS } from "../../../github/github-connection.js";
import { IntegrationsProvider } from "../../../integrations/use-integrations-page.js";
import { deduplicatePushRouter } from "../../../stack-router.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export const unstable_settings = { anchor: "index" };

export default function SettingsLayout() {
  const colors = useColors();
  const scheme = useBarScheme();

  return (
    <IntegrationsProvider>
      <Stack
        UNSTABLE_router={deduplicatePushRouter}
        screenOptions={{
          title: "",
          headerUserInterfaceStyle: scheme,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerBackButtonDisplayMode: "minimal",
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.GROUPED },
        }}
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
        <Stack.Screen
          name="billing"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.BILLING] }}
        />
        <Stack.Screen name="member" />
        <Stack.Screen name="invitation" />
        <Stack.Screen name="github" options={{ title: GITHUB_WORDS.NAME }} />
        <Stack.Screen name="notifications" options={{ title: PUSH_NOTIFICATIONS_TITLE }} />
        <Stack.Screen
          name="agents"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.AGENTS] }}
        />
        <Stack.Screen
          name="connected-accounts"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.CONNECTED_ACCOUNTS] }}
        />
        <Stack.Screen name="integration" />
        <Stack.Screen
          name="machines"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.HOSTS] }}
        />
        <Stack.Screen name="machine-connect" options={{ title: HOST_CONNECT_WORDS.TITLE }} />
        <Stack.Screen
          name="skills"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.SKILLS] }}
        />
        <Stack.Screen name="skill" />
        <Stack.Screen name="skill-edit" />
        <Stack.Screen name="mcp" options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MCP] }} />
        <Stack.Screen name="mcp-app" />
        <Stack.Screen
          name="cloud-environment"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ENVIRONMENT] }}
        />
        <Stack.Screen
          name="memory"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MEMORY] }}
        />
        <Stack.Screen name="memory-edit" />
        <Stack.Screen
          name="experimental"
          options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.EXPERIMENTAL] }}
        />
        <Stack.Screen name="about" options={{ title: SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ABOUT] }} />
        <Stack.Screen name="feedback" options={{ title: FEEDBACK_WORDS.TITLE }} />
      </Stack>
    </IntegrationsProvider>
  );
}
