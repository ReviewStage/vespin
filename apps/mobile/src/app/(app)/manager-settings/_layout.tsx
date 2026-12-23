import { BAR_TITLE, useBarScheme, useColors } from "@repo/ui-native";
import { Stack } from "expo-router";
import { deduplicatePushRouter } from "../../../stack-router.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function ManagerSettingsLayout() {
  const colors = useColors();

  return (
    <Stack
      UNSTABLE_router={deduplicatePushRouter}
      screenOptions={{
        title: "",
        headerUserInterfaceStyle: useBarScheme(),
        headerTintColor: colors.TEXT,
        headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.GROUPED },
      }}
    />
  );
}
