import { BAR_TITLE, useBarScheme, useColors } from "@repo/ui-native";
import { Stack } from "expo-router";
import { SetupPlaceProvider } from "../../../setup/setup-place.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function SetupLayout() {
  const colors = useColors();
  const scheme = useBarScheme();

  return (
    <SetupPlaceProvider>
      <Stack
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
        <Stack.Screen name="index" options={{ title: "" }} />
        <Stack.Screen name="[step]" />
      </Stack>
    </SetupPlaceProvider>
  );
}
