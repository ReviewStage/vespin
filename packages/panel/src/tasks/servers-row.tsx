import { namedServers, serversChoiceWords } from "@repo/features/agent-servers-model";
import { INTEGRATION_PROVIDER_LIST, INTEGRATION_STATUS } from "@repo/features/integration-wire";
import type { FailureSurface } from "@repo/features/shown-failure";
import { loadingWords, MCP_SERVER_LABEL } from "@repo/features/words";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  ChipName,
  ErrorState,
  SETTINGS_SKELETON_CONTROL,
  SettingsControlSkeleton,
  SettingsRow,
  SkeletonRegion,
} from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { unreadShown } from "../failure-report.js";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useOpenSettings } from "../open-settings.js";
import { AgentServersButton } from "./agent-servers.js";
import { useCustomServers } from "./custom-servers.js";

function UnreadServersRow({
  failed,
  readFailure,
  onRetry,
}: {
  failed: boolean;
  readFailure: FailureSurface;
  onRetry: () => void;
}): React.JSX.Element {
  if (failed) {
    return (
      <SettingsRow
        label={<ReplayUnmask>{MCP_SERVER_LABEL.many}</ReplayUnmask>}
        below={() => (
          <ReplayUnmask>
            <ErrorState onRetry={onRetry} failure={unreadShown(readFailure)}>
              Couldn't load your connected MCP servers.
            </ErrorState>
          </ReplayUnmask>
        )}
      />
    );
  }

  return <ServersRowSkeleton />;
}

function ServersRowSkeleton(): React.JSX.Element {
  return (
    <SettingsRow label={<ReplayUnmask>{MCP_SERVER_LABEL.many}</ReplayUnmask>}>
      {() => (
        <SkeletonRegion label={loadingWords("your connected MCP servers")}>
          <SettingsControlSkeleton control={SETTINGS_SKELETON_CONTROL.SELECT} />
        </SkeletonRegion>
      )}
    </SettingsRow>
  );
}

export function OwnServersRow({
  workspaceId,
  disabled,
  onSwitch,
  readFailure,
}: {
  workspaceId: string | undefined;
  disabled: readonly string[];
  onSwitch: (disabled: readonly string[]) => void;
  readFailure: FailureSurface;
}): React.JSX.Element {
  const statuses = useIntegrationStatuses();
  const openSettings = useOpenSettings();
  const custom = useCustomServers(workspaceId, disabled).switches;
  const read = INTEGRATION_PROVIDER_LIST.some((provider) => statuses.statusOf(provider));

  if (!read) {
    return (
      <UnreadServersRow
        failed={statuses.readFailed}
        readFailure={readFailure}
        onRetry={() => void statuses.read()}
      />
    );
  }

  const connected = namedServers({
    statusOf: statuses.statusOf,
    accountsOf: statuses.accountsOf,
    standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
  });

  const words = serversChoiceWords({
    on: [
      ...connected
        .filter((server) => !disabled.includes(server.connection))
        .map((server) => server.name),
      ...custom.filter((server) => server.on).map((server) => server.name),
    ],
    off: [
      ...connected
        .filter((server) => disabled.includes(server.connection))
        .map((server) => server.name),
      ...custom.filter((server) => !server.on).map((server) => server.name),
    ],
  });

  return (
    <SettingsRow
      label={<ReplayUnmask>{MCP_SERVER_LABEL.many}</ReplayUnmask>}
      description={words.note}
    >
      {() => (
        <AgentServersButton
          servers={{
            workspaceId,
            disabled,
            onSwitch,
            onOpenSettings: () => openSettings({ page: SETTINGS_VIEW.CONNECTED_ACCOUNTS }),
          }}
          statuses={statuses}
          face={
            <ChipName>
              <ReplayUnmask>{words.face}</ReplayUnmask>
            </ChipName>
          }
        />
      )}
    </SettingsRow>
  );
}
