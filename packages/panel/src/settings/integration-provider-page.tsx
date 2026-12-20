import { namedServers, serverRows } from "@repo/features/agent-servers-model";
import { connectionHealth } from "@repo/features/integration-health";
import {
  INTEGRATION_ROW_WORDS,
  INTEGRATIONS_PAGE_WORDS,
} from "@repo/features/integration-settings-words";
import {
  INTEGRATION_ACCOUNTS_MAX,
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import {
  BUTTON_VARIANT,
  Button,
  GAP,
  ProviderMark,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  Stack,
} from "@repo/ui";
import { PlusIcon } from "@repo/ui/icons";
import { grantedBySignIn } from "../integration-grant.js";
import {
  INTEGRATION_ROW_NAMED,
  IntegrationDisconnectRow,
  IntegrationRow,
  useRowGrant,
} from "../integration-row.js";
import { type IntegrationStatuses, useIntegrationStatuses } from "../integration-statuses.js";
import { useIntegrationToolReads } from "../integration-tools.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { YourSlackSection } from "./your-slack-section.js";

const NOT_OFFERED = (name: string) => `${name} isn't available here.`;

const ADD_ACCOUNT = {
  PRESS: "Add account",
  RUNNING: "Opening the sign-in",
} as const;

const PROVIDER_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: [{ described: false, mark: SETTINGS_ROW_MARK_WIDTH, controls: [], end: [] }],
  },
  {
    headed: false,
    rows: [{ described: true, controls: [SETTINGS_SKELETON_CONTROL.BUTTON] }],
  },
];

function heldBy(statuses: IntegrationStatuses, server: string): boolean {
  const status = statuses.statusOf(server);

  return status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED;
}

export function IntegrationProviderPage({
  provider,
}: {
  provider: IntegrationProvider;
}): React.JSX.Element {
  if (provider !== INTEGRATION_PROVIDER.SLACK) return <ProviderAccounts provider={provider} />;

  return (
    <Stack gap={GAP.PAGE}>
      <YourSlackSection />
      <ProviderAccounts provider={provider} />
    </Stack>
  );
}

function ProviderAccounts({ provider }: { provider: IntegrationProvider }): React.JSX.Element {
  const statuses = useIntegrationStatuses();
  const name = INTEGRATION_NAME[provider];

  const { reads, retry } = useIntegrationToolReads(
    namedServers({
      statusOf: statuses.statusOf,
      accountsOf: statuses.accountsOf,
      standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
    })
      .filter((server) => server.provider === provider)
      .map((server) => server.connection),
  );

  const adding = useRowGrant(statuses, { provider, connection: provider, name });
  const healthOf = (server: string) => connectionHealth(provider, reads[server]);
  const status = statuses.statusOf(provider);

  if (status === undefined && !statuses.readFailed) {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords("the integrations")}
        sections={PROVIDER_SKELETON}
      />
    );
  }

  if (statuses.readFailed) {
    return (
      <SettingsSection>
        <ReadFailed
          line={INTEGRATIONS_PAGE_WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.INTEGRATIONS_READ}
          error={statuses.readError}
          onRetry={() => void statuses.read()}
        />
      </SettingsSection>
    );
  }

  if (status === INTEGRATION_STATUS.UNAVAILABLE) {
    return (
      <SettingsSection>
        <SettingsRow
          leading={
            <SettingsRowMark>
              <ProviderMark provider={provider} />
            </SettingsRowMark>
          }
          label={name}
          description={NOT_OFFERED(name)}
        />
      </SettingsSection>
    );
  }

  const rows = serverRows({
    statusOf: statuses.statusOf,
    healthOf,
    signInOf: statuses.signInOf,
    accountsOf: statuses.accountsOf,
    readFailed: statuses.readFailed,
    disabled: [],
  }).filter((row) => row.provider === provider);

  const held = rows.filter((row) => heldBy(statuses, row.connection));

  if (held.length === 0) {
    return (
      <SettingsSection>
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

  const addable =
    !grantedBySignIn(provider) &&
    statuses.canAdd(provider) &&
    (rows[0]?.accounts ?? 0) < INTEGRATION_ACCOUNTS_MAX;

  return (
    <Stack gap={GAP.PAGE}>
      <SettingsSection
        {...settingsSectionHead(SECTION.INTEGRATION_ACCOUNTS, { group: `${name} accounts` })}
        action={
          addable ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<PlusIcon />}
              label={`${INTEGRATION_ROW_WORDS.ADD_ACCOUNT} at ${name}`}
              busy={adding.busy}
              busyLabel={ADD_ACCOUNT.RUNNING}
              onClick={adding.add}
            >
              {ADD_ACCOUNT.PRESS}
            </Button>
          ) : undefined
        }
      >
        {rows.map((row, at) => (
          <IntegrationRow
            key={row.connection}
            row={row}
            named={INTEGRATION_ROW_NAMED.ACCOUNT}
            statuses={statuses}
            health={healthOf(row.connection)}
            refusal={at === 0 ? adding.rejection : undefined}
            anchor={at === 0 ? provider : undefined}
            leaves={held.length > 1}
            onRetryTools={() => retry(row.connection)}
          />
        ))}
      </SettingsSection>
      {held.length === 1 && held[0] !== undefined ? (
        <SettingsSection>
          <IntegrationDisconnectRow row={held[0]} />
        </SettingsSection>
      ) : null}
    </Stack>
  );
}
