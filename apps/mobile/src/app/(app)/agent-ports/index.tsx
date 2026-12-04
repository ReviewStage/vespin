import { useLocalSearchParams } from "expo-router";
import { AgentPortsScreen } from "../../../screens/agent-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function AgentPortsRoute() {
  const { agent = "" } = useLocalSearchParams<{ agent: string }>();

  return <AgentPortsScreen agentId={agent} />;
}
