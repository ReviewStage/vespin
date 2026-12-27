import { useLocalSearchParams } from "expo-router";
import { ClaudeSignIn } from "../../../agent-keys/claude-sign-in.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function ClaudeSignInRoute() {
  const { subscriptionId } = useLocalSearchParams<{ subscriptionId?: string }>();

  return <ClaudeSignIn replacing={subscriptionId} />;
}
