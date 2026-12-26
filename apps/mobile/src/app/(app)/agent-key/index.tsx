import { HARNESSES } from "@repo/features/agent-credentials-model";
import { Redirect, useLocalSearchParams } from "expo-router";
import { AgentKeyPaste } from "../../../agent-keys/agent-key-paste.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function AgentKeyRoute() {
  const { provider = "" } = useLocalSearchParams<{ provider: string }>();
  const harness = HARNESSES.find((one) => one === provider);

  if (harness === undefined) return <Redirect href="/" />;

  return <AgentKeyPaste provider={harness} />;
}
