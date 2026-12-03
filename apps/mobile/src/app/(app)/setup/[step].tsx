import { SETUP_STEP } from "@repo/settings";
import { Redirect, useLocalSearchParams } from "expo-router";
import { SetupStepScreen } from "../../../screens/setup-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function SetupStepRoute() {
  const { step = "" } = useLocalSearchParams<{ step: string }>();
  const known = Object.values(SETUP_STEP).find((one) => one === step);

  if (known === undefined) return <Redirect href="/setup" />;

  return <SetupStepScreen step={known} />;
}
