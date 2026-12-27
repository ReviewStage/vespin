import { useLocalSearchParams } from "expo-router";
import { ManagerUsageScreen } from "../../../screens/agent-usage-screen.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function ManagerUsageRoute() {
  const { agent = "" } = useLocalSearchParams<{ agent: string }>();

  return <ManagerUsageScreen agentId={agent} />;
}
