import { Stack } from "expo-router";
import { useGroupedPageOptions } from "../../../sheet-stack.js";
import { deduplicatePushRouter } from "../../../stack-router.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function SetupLayout() {
  const options = useGroupedPageOptions();

  return (
    <Stack UNSTABLE_router={deduplicatePushRouter} screenOptions={options}>
      <Stack.Screen name="index" options={{ title: "" }} />
      <Stack.Screen name="[step]" />
      <Stack.Screen name="provider" />
    </Stack>
  );
}
