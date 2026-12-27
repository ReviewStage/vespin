import { useLocalSearchParams } from "expo-router";
import { GeminiSignIn } from "../../../agent-keys/gemini-sign-in.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function GeminiSignInRoute() {
  const { subscriptionId } = useLocalSearchParams<{ subscriptionId?: string }>();

  return <GeminiSignIn replacing={subscriptionId} />;
}
