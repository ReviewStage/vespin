import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import type { WorkspaceIntegrations } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  WORKSPACE_SERVICE_OPENING,
  WORKSPACE_SERVICE_WORDS,
  type WorkspaceService,
} from "@repo/features/workspace-services";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { ConnectionRow, INTEGRATION_MARK_ASSET, useAsyncAction } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import { SETTINGS_ROUTE } from "./settings-button.js";
import { refusalOf, useWrite } from "./use-write.js";

interface WorkspaceIntegrationsHeld {
  readonly integrations: WorkspaceIntegrations | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useWorkspaceIntegrations(workspaceId: string): WorkspaceIntegrationsHeld {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW]({ workspaceId: id }),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_INTEGRATIONS][workspaceId],
      [workspaceId],
    ),
  );

  const retry = () =>
    void acts[ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY]({ workspaceId }).catch((cause: unknown) =>
      console.error("Failed to refetch workspace connections.", cause),
    );

  return {
    integrations: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry,
  };
}

const INSTALL_ACT = {
  [INTEGRATION_PROVIDER.SLACK]: ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL,
  [INTEGRATION_PROVIDER.SENTRY]: ACT_KIND.WORKSPACE_SENTRY_INSTALL,
  [INTEGRATION_PROVIDER.LINEAR]: ACT_KIND.WORKSPACE_LINEAR_INSTALL,
} as const satisfies Record<WorkspaceService, string>;

export function ServiceConnectRow({
  workspace,
  service,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const opening = useAsyncAction(() => ACT_UNREACHED_WORDS);

  const connect = () =>
    void opening.run(() =>
      refusalOf(write, () => acts[INSTALL_ACT[service]]({ workspaceId: workspace.id })),
    );

  return (
    <ConnectionRow
      name={INTEGRATION_NAME[service]}
      mark={INTEGRATION_MARK_ASSET[service]}
      lines={opening.refusal === undefined ? [] : [{ text: opening.refusal, problem: true }]}
      act={
        managesWorkspace(workspace)
          ? {
              label: opening.running
                ? WORKSPACE_SERVICE_OPENING[service]
                : WORKSPACE_SERVICE_WORDS.CONNECT,
              disabled: opening.running,
              onPress: connect,
            }
          : undefined
      }
    />
  );
}

export function ServicePageRow({
  workspace,
  service,
  connected,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
  readonly connected: boolean;
}) {
  const router = useRouter();

  if (!connected) return <ServiceConnectRow workspace={workspace} service={service} />;

  return (
    <ConnectionRow
      name={INTEGRATION_NAME[service]}
      mark={INTEGRATION_MARK_ASSET[service]}
      lines={[]}
      onOpen={() =>
        router.push({ pathname: SETTINGS_ROUTE.WORKSPACE_SERVICE, params: { service } })
      }
    />
  );
}
