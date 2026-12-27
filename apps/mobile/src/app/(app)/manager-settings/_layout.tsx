import { Stack } from "expo-router";
import { useGroupedPageOptions } from "../../../sheet-stack.js";
import { deduplicatePushRouter } from "../../../stack-router.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function ManagerSettingsLayout() {
  const options = useGroupedPageOptions();

  return <Stack UNSTABLE_router={deduplicatePushRouter} screenOptions={options} />;
}
