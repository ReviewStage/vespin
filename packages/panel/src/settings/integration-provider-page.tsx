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
import { loadingWords, readFailedWords } from "@repo/features/words";
import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  ANNOUNCE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  ErrorLine,
  GAP,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_SKELETON_CONTROL,
  SettingsPageAction,
  SettingsRow,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  Stack,
  usePhoneSettingsRows,
} from "@repo/ui";
import { PlusIcon } from "@repo/ui/icons";
import { refusedShown } from "../failure-report.js";
import { grantedBySignIn } from "../integration-grant.js";
import { IntegrationRow, useRowGrant } from "../integration-row.js";
import { type IntegrationStatuses, useIntegrationStatuses } from "../integration-statuses.js";
import { useIntegrationToolReads } from "../integration-tools.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const ADD_ACCOUNT = {
  PRESS: "Add account",
  RUNNING: "Opening the sign-in",
} as const;

export const NO_ACCOUNT = "No account connected";

const WORKSPACE_APPS: ReadonlySet<IntegrationProvider> = new Set([
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.LINEAR,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.SLACK,
]);

export function connectWords(provider: IntegrationProvider): string {
  return WORKSPACE_APPS.has(provider) ? "Connect account" : "Connect";
}

export function useConnectSize(): ButtonSize | undefined {
  return usePhoneSettingsRows() ? BUTTON_SIZE.COMPACT : undefined;
}

const PROVIDER_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: [{ described: false, controls: [], end: [SETTINGS_SKELETON_CONTROL.MORE] }],
  },
];

function heldBy(statuses: IntegrationStatuses, server: string): boolean {
  const status = statuses.statusOf(server);

  return status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED;
}

export function IntegrationProviderPage({
  provider,
  apart,
  unoffered,
  underYou = false,
}: {
  provider: IntegrationProvider;
  apart?: React.JSX.Element | undefined;
  unoffered?: React.JSX.Element | undefined;
  underYou?: boolean;
}): React.JSX.Element {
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
  const size = useConnectSize();
  const healthOf = (server: string) => connectionHealth(provider, reads[server]);
  const status = statuses.statusOf(provider);

  if (status === undefined && !statuses.readFailed) {
    return (
      <>
        <SettingsSectionsSkeleton
          label={loadingWords("the integrations")}
          sections={PROVIDER_SKELETON}
        />
        {apart === undefined ? null : <SettingsSection>{apart}</SettingsSection>}
      </>
    );
  }

  if (statuses.readFailed) {
    return (
      <SettingsSection>
        <ReadFailed
          line={readFailedWords(`your ${name} account`)}
          surface={FAILURE_SURFACE.INTEGRATIONS_READ}
          error={statuses.readError}
          onRetry={() => void statuses.read()}
        />
        {apart}
      </SettingsSection>
    );
  }

  if (status === INTEGRATION_STATUS.UNAVAILABLE) {
    return (
      unoffered ?? (
        <>
          <SettingsSection empty={INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(name)} />
          {apart === undefined ? null : <SettingsSection>{apart}</SettingsSection>}
        </>
      )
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

  const shown =
    held.length > 0 ? rows : rows.filter((row) => statuses.signInOf(row.connection) !== undefined);

  const addable =
    held.length > 0 &&
    !grantedBySignIn(provider) &&
    statuses.canAdd(provider) &&
    (rows[0]?.accounts ?? 0) < INTEGRATION_ACCOUNTS_MAX;

  const refusal = refusedShown(adding.rejection, FAILURE_SURFACE.INTEGRATION_RECONNECT);
  const yourAccount = `${name} account`;

  if (underYou && shown.length === 0) {
    return (
      <div {...searchAnchorProps(provider)}>
        <SettingsSection>
          <SettingsRow controls={SETTINGS_ROW_CONTROLS.BESIDE} label={yourAccount} error={refusal}>
            {() => (
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                size={size}
                label={`${INTEGRATION_ROW_WORDS.CONNECT} ${yourAccount}`}
                busy={adding.busy}
                busyLabel={ADD_ACCOUNT.RUNNING}
                onClick={adding.connect}
              >
                {INTEGRATION_ROW_WORDS.CONNECT}
              </Button>
            )}
          </SettingsRow>
          {apart}
        </SettingsSection>
      </div>
    );
  }

  return (
    <>
      {shown.length === 0 ? (
        <SettingsPageAction>
          <Button
            variant={BUTTON_VARIANT.PRIMARY}
            busy={adding.busy}
            busyLabel={ADD_ACCOUNT.RUNNING}
            onClick={adding.connect}
          >
            {connectWords(provider)}
          </Button>
        </SettingsPageAction>
      ) : addable ? (
        <SettingsPageAction>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<PlusIcon />}
            busy={adding.busy}
            busyLabel={ADD_ACCOUNT.RUNNING}
            onClick={adding.add}
          >
            {ADD_ACCOUNT.PRESS}
          </Button>
        </SettingsPageAction>
      ) : null}
      <div {...searchAnchorProps(provider)}>
        <Stack gap={GAP.CONTROL}>
          <SettingsSection
            {...settingsSectionHead(SECTION.INTEGRATION_ACCOUNTS, {
              group: underYou ? undefined : "Accounts",
            })}
            empty={shown.length === 0 && apart === undefined ? NO_ACCOUNT : undefined}
          >
            {shown.map((row) => (
              <IntegrationRow
                key={row.connection}
                row={row}
                statuses={statuses}
                health={healthOf(row.connection)}
                onRetryTools={() => retry(row.connection)}
                fixedLabel={underYou && shown.length === 1 ? yourAccount : undefined}
              />
            ))}
            {apart}
          </SettingsSection>
          <ErrorLine level={ANNOUNCE.ALERT} error={refusal} />
        </Stack>
      </div>
    </>
  );
}
