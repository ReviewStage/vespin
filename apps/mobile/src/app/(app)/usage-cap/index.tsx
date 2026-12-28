import { Redirect, useLocalSearchParams } from "expo-router";
import { useAgentKeys } from "../../../agent-keys/agent-keys.js";
import { UsageCap } from "../../../agent-keys/usage-cap.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function UsageCapRoute() {
  const { subscriptionId } = useLocalSearchParams<{ subscriptionId: string }>();
  const plan = useAgentKeys().answer?.subscriptions?.find((one) => one.id === subscriptionId);

  return plan === undefined ? <Redirect href="/" /> : <UsageCap plan={plan} />;
}
