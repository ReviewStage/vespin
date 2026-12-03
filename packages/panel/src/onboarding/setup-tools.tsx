import { namedServers, serverRows } from "@repo/features/agent-servers-model";
import { connectionHealth } from "@repo/features/integration-health";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readingWords } from "@repo/features/words";
import {
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
} from "@repo/ui";
import { INTEGRATION_ROW_NAMED, IntegrationRow } from "../integration-row.js";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useIntegrationToolReads } from "../integration-tools.js";
import { ReadFailed } from "../settings/marks.js";

export const TOOLS_PURPOSE =
  "Agents read and update these with your own access. Change them anytime in Settings.";

const TOOLS: readonly IntegrationProvider[] = [
  INTEGRATION_PROVIDER.LINEAR,
  INTEGRATION_PROVIDER.SLACK,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.NOTION,
];

const FIRST_TOOL = INTEGRATION_PROVIDER.LINEAR;

const TOOLS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: false,
    rows: TOOLS.map(() => ({
      described: true,
      mark: SETTINGS_ROW_MARK_WIDTH,
      controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
    })),
  },
];

export function ToolRows(): React.JSX.Element {
  const statuses = useIntegrationStatuses();

  const { reads, retry } = useIntegrationToolReads(
    namedServers({
      statusOf: statuses.statusOf,
      accountsOf: statuses.accountsOf,
      standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
    })
      .filter((server) => TOOLS.includes(server.provider))
      .map((server) => server.connection),
  );

  const read = TOOLS.some((provider) => statuses.statusOf(provider) !== undefined);

  if (!read && !statuses.readFailed) {
    return (
      <SettingsSectionsSkeleton
        label={readingWords("the integrations")}
        sections={TOOLS_SKELETON}
      />
    );
  }

  const healthOf = (server: string) =>
    connectionHealth(integrationConnectionOf(server)?.provider ?? FIRST_TOOL, reads[server]);

  const rows = serverRows({
    statusOf: statuses.statusOf,
    healthOf,
    signInOf: statuses.signInOf,
    accountsOf: statuses.accountsOf,
    readFailed: statuses.readFailed,
    disabled: [],
  })
    .filter((row) => TOOLS.includes(row.provider))
    .toSorted((one, other) => TOOLS.indexOf(one.provider) - TOOLS.indexOf(other.provider));

  return (
    <SettingsSection>
      {statuses.readFailed ? (
        <ReadFailed
          line="Your tools could not be read."
          surface={FAILURE_SURFACE.INTEGRATIONS_READ}
          error={statuses.readError}
          onRetry={() => void statuses.read()}
        />
      ) : null}
      {rows.map((row) => (
        <IntegrationRow
          key={row.connection}
          row={row}
          named={INTEGRATION_ROW_NAMED.PROVIDER}
          health={healthOf(row.connection)}
          statuses={statuses}
          onRetryTools={() => retry(row.connection)}
        />
      ))}
    </SettingsSection>
  );
}
