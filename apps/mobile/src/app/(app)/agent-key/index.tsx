import { HARNESSES_DRAWN } from "@repo/features/agent-credentials-model";
import { PROVIDER_KEY_SCOPE } from "@repo/features/provider-key-wire";
import { Redirect, useLocalSearchParams } from "expo-router";
import { AgentKeyPaste } from "../../../agent-keys/agent-key-paste.js";
import { PASTE_KIND } from "../../../agent-keys/agent-keys.js";
import { useSignedInWorkspace } from "../../../integrations/signed-in-workspace.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function AgentKeyRoute() {
  const {
    provider = "",
    kind = "",
    subscriptionId,
    scope,
  } = useLocalSearchParams<{
    provider: string;
    kind: string;
    subscriptionId?: string;
    scope?: string;
  }>();

  const { accountId, workspaceId } = useSignedInWorkspace();
  const harness = HARNESSES_DRAWN.find((one) => one === provider);
  const paste = Object.values(PASTE_KIND).find((one) => one === kind);

  if (harness === undefined || paste === undefined) return <Redirect href="/" />;

  return (
    <AgentKeyPaste
      key={`${accountId}:${workspaceId}`}
      provider={harness}
      kind={paste}
      replacing={subscriptionId}
      shared={scope === PROVIDER_KEY_SCOPE.WORKSPACE}
    />
  );
}
