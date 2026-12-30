import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  foundProviderGroups,
  namedServers,
  type ProviderGroup,
  SERVER_SECTION,
  type ServerRow,
  searchServers,
  serverRows,
} from "@repo/features/agent-servers-model";
import { CONNECTION_REQUEST_WORDS } from "@repo/features/feedback";
import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import { type ConnectionHealth, connectionHealth } from "@repo/features/integration-health";
import {
  DISCORD_ROW_WORDS,
  INTEGRATIONS_PAGE_WORDS,
} from "@repo/features/integration-settings-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, SIGNED_OUT_WORDS } from "@repo/features/words";
import type { WorkspaceIntegrations } from "@repo/features/workspace-integrations-live";
import {
  workspaceServiceAccounts,
  workspaceServiceFromWire,
  workspaceServiceOffered,
} from "@repo/features/workspace-services";
import type { Workspace } from "@repo/features/workspace-wire";
import { heldValue } from "@repo/host/held-read";
import {
  isRepositorySubPage,
  SETTINGS_SCOPE_HEADING,
  type SettingsSubPage,
} from "@repo/settings/settings-views";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  GAP,
  MARK_PROVIDER,
  ProviderMark,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SearchField,
  SettingsEmpty,
  SettingsGroup,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  Shortcut,
  Stack,
  TEXT_BUTTON_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { ShownWorkspaceProvider } from "../current-workspace.js";
import { IntegrationLinkRow } from "../integration-row.js";
import {
  type IntegrationStatuses,
  IntegrationStatusesProvider,
  useIntegrationStatuses,
} from "../integration-statuses.js";
import { useIntegrationToolReads } from "../integration-tools.js";
import { useLiveRead, workspaceIntegrationsQuery } from "../live-reads.js";
import { useOpenConnectionRequest } from "../open-feedback.js";
import { focusSearchField, Highlighted } from "../search-field.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { CustomMcpServersSection } from "./custom-mcp-servers.js";
import { GitHubTokenRow } from "./github-token-row.js";
import { IntegrationProviderPage } from "./integration-provider-page.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SlackAppPage } from "./slack-app-page.js";
import { WorkspaceConnectionGroup } from "./workspace-integrations.js";

export interface IntegrationsFilter {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
}

const FILTER_INPUT_ID = "integrations-filter-input";

const FILTER_PLACEHOLDER = INTEGRATIONS_PAGE_WORDS.SEARCH;

const PAGE_LINE = {
  SIGNED_OUT: SIGNED_OUT_WORDS,
  READ_FAILED: INTEGRATIONS_PAGE_WORDS.READ_FAILED,
  NONE_OFFERED: INTEGRATIONS_PAGE_WORDS.NONE_OFFERED,
} as const;

const CONNECTED_SKELETON_ROWS = 2;

const INTEGRATIONS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: INTEGRATION_PROVIDER_LIST.slice(0, CONNECTED_SKELETON_ROWS).map(() => ({
      described: false,
      mark: SETTINGS_ROW_MARK_WIDTH,
      controls: [],
      end: [SETTINGS_SKELETON_CONTROL.MORE],
    })),
  },
  {
    headed: true,
    rows: INTEGRATION_PROVIDER_LIST.slice(CONNECTED_SKELETON_ROWS).map(() => ({
      described: false,
      mark: SETTINGS_ROW_MARK_WIDTH,
      controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
      end: [SETTINGS_SKELETON_CONTROL.MORE],
    })),
  },
];

const GITHUB = INTEGRATION_PROVIDER.GITHUB;

function FilterField({ filter }: { filter: IntegrationsFilter }): React.JSX.Element {
  const field = useRef<HTMLInputElement | null>(null);
  const { query, onQueryChange } = filter;
  useAppCommand(APP_COMMAND.FIND, () => focusSearchField(FILTER_INPUT_ID));

  return (
    <search>
      <SearchField
        ref={field}
        id={FILTER_INPUT_ID}
        label={FILTER_PLACEHOLDER}
        placeholder={FILTER_PLACEHOLDER}
        keyShortcuts={commandKeys(APP_COMMAND.FIND).aria}
        value={query}
        onChange={onQueryChange}
        shortcut={<Shortcut keys={commandKeys(APP_COMMAND.FIND)} />}
        onClear={() => onQueryChange("")}
        onEscape={() => {
          if (query.length > 0) onQueryChange("");
          else field.current?.blur();
        }}
      />
    </search>
  );
}

function NoMatchNote({ query }: { query: string }): React.JSX.Element {
  const words = INTEGRATIONS_PAGE_WORDS.NO_MATCH(query);
  useAnnounceShown(ANNOUNCE.POLITE, words);

  return (
    <ReplayPrivate>
      <SettingsEmpty>{words}</SettingsEmpty>
    </ReplayPrivate>
  );
}

function useListedStatuses(workspaceId: string | undefined): IntegrationStatuses {
  const statuses = useIntegrationStatuses();
  const integrations = useQuery(workspaceIntegrationsQuery(workspaceId)).data;

  const offeredToWorkspace = (server: string) => {
    if (server === GITHUB) return workspaceId !== undefined;
    const service = workspaceServiceFromWire(server);

    return (
      service !== undefined &&
      integrations !== undefined &&
      workspaceServiceOffered(service, integrations)
    );
  };

  return {
    ...statuses,
    statusOf: (server) => {
      const status = statuses.statusOf(server);

      return status === INTEGRATION_STATUS.UNAVAILABLE && offeredToWorkspace(server)
        ? INTEGRATION_STATUS.DISCONNECTED
        : status;
    },
  };
}

function workspaceAccountNames(
  provider: IntegrationProvider,
  workspace: Workspace | undefined,
  integrations: WorkspaceIntegrations | undefined,
): readonly string[] | undefined {
  if (provider === GITHUB) {
    const accounts = workspace === undefined ? [] : activeGitHubAccounts(workspace);

    return accounts.length === 0 ? undefined : accounts.map(({ login }) => login);
  }

  const service = workspaceServiceFromWire(provider);

  const accounts =
    service === undefined || integrations === undefined
      ? []
      : workspaceServiceAccounts(service, integrations);

  return accounts.length === 0 ? undefined : accounts.flatMap(({ name }) => name ?? []);
}

interface ListedApp {
  readonly rows: readonly ServerRow[];
  readonly workspaceNames: readonly string[] | undefined;
}

const { YOU, WORKSPACE } = SETTINGS_SCOPE_HEADING;

const LISTED_HEADINGS = [undefined, YOU, WORKSPACE, SERVER_SECTION.NOT_CONNECTED] as const;

interface ListedGroup {
  readonly heading: (typeof LISTED_HEADINGS)[number];
  readonly apps: readonly ListedApp[];
}

function listedGroups(
  groups: readonly ProviderGroup[],
  workspaceNamesOf: (provider: IntegrationProvider) => readonly string[] | undefined,
): readonly ListedGroup[] {
  const listed = groups.flatMap(({ heading, providers }) =>
    providers.map((rows) => {
      if (heading === SERVER_SECTION.CONNECTED) {
        return { heading: YOU, rows, workspaceNames: undefined };
      }

      const workspaceNames = rows[0] && workspaceNamesOf(rows[0].provider);

      return { heading: workspaceNames === undefined ? heading : WORKSPACE, rows, workspaceNames };
    }),
  );

  return LISTED_HEADINGS.map((heading) => ({
    heading,
    apps: listed.filter((app) => app.heading === heading),
  }));
}

function DiscordRow({ tokens }: { tokens: readonly string[] }): React.JSX.Element {
  return (
    <SettingsRow
      leading={
        <SettingsRowMark>
          <ProviderMark provider={MARK_PROVIDER.DISCORD} />
        </SettingsRowMark>
      }
      label={<Highlighted text={DISCORD_ROW_WORDS.NAME} tokens={tokens} />}
      description={DISCORD_ROW_WORDS.DESCRIPTION}
    />
  );
}

function beforeDiscord({ rows }: ListedApp): boolean {
  const provider = rows[0]?.provider;

  return (
    provider !== undefined &&
    INTEGRATION_NAME[provider].localeCompare(DISCORD_ROW_WORDS.NAME, "en") < 0
  );
}

function IntegrationRows({
  filter,
  workspace,
  onOpen,
}: {
  filter: IntegrationsFilter;
  workspace: Workspace | undefined;
  onOpen: (provider: SettingsSubPage) => void;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const statuses = useListedStatuses(workspaceId);
  const { held } = useLiveRead(workspaceIntegrationsQuery(workspaceId));

  const { reads } = useIntegrationToolReads(
    namedServers({
      statusOf: statuses.statusOf,
      accountsOf: statuses.accountsOf,
      standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
    }).map((server) => server.connection),
  );

  const { query } = filter;

  const read = INTEGRATION_PROVIDER_LIST.some((provider) => statuses.statusOf(provider));

  if (!read && !statuses.readFailed) {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords("the integrations")}
        sections={INTEGRATIONS_SKELETON}
      />
    );
  }

  const healthOf = (server: string) =>
    connectionHealth(integrationConnectionOf(server)?.provider ?? GITHUB, reads[server]);

  const rows = serverRows({
    statusOf: statuses.statusOf,
    healthOf,
    signInOf: statuses.signInOf,
    accountsOf: statuses.accountsOf,
    readFailed: statuses.readFailed,
    disabled: [],
  });

  const tokens = searchTokens(query);

  const integrations = heldValue(held);

  const discordShown =
    integrations?.discordConnected === true &&
    matchesTokens([DISCORD_ROW_WORDS.NAME, DISCORD_ROW_WORDS.KEYWORDS], tokens);

  const holdsDiscord = (group: ListedGroup) => discordShown && group.heading === WORKSPACE;

  const workspaceNamesOf = (provider: IntegrationProvider) =>
    workspaceAccountNames(provider, workspace, integrations);

  const searched = new Set(searchServers(rows, query).map((row) => row.provider));

  const matching = rows.filter(
    ({ provider }) =>
      searched.has(provider) ||
      matchesTokens([INTEGRATION_NAME[provider], ...(workspaceNamesOf(provider) ?? [])], tokens),
  );

  const found = listedGroups(foundProviderGroups(matching, ""), workspaceNamesOf).filter(
    (group) => group.apps.length > 0 || holdsDiscord(group),
  );

  return (
    <Stack gap={GAP.PAGE}>
      {statuses.readFailed ? (
        <SettingsSection>
          <ReadFailed
            line={PAGE_LINE.READ_FAILED}
            surface={FAILURE_SURFACE.INTEGRATIONS_READ}
            error={statuses.readError}
            onRetry={() => void statuses.read()}
          />
        </SettingsSection>
      ) : null}
      {rows.length === 0 && found.length === 0 ? (
        <SettingsEmpty>{PAGE_LINE.NONE_OFFERED}</SettingsEmpty>
      ) : null}
      {rows.length > 0 && found.length === 0 ? <NoMatchNote query={query} /> : null}
      {found.map((group) => {
        const rowsOf = ({ rows: own, workspaceNames }: ListedApp) => (
          <ProviderRows
            key={own[0]?.provider}
            rows={own}
            workspaceNames={workspaceNames}
            statuses={statuses}
            healthOf={healthOf}
            tokens={tokens}
            onOpen={onOpen}
          />
        );

        return (
          <SettingsSection
            key={group.heading ?? "unread"}
            {...settingsSectionHead(SECTION.INTEGRATIONS_GROUP, { group: group.heading })}
          >
            {[
              ...group.apps.filter(beforeDiscord).map(rowsOf),
              ...(holdsDiscord(group) ? [<DiscordRow key="discord" tokens={tokens} />] : []),
              ...group.apps.filter((app) => !beforeDiscord(app)).map(rowsOf),
            ]}
          </SettingsSection>
        );
      })}
    </Stack>
  );
}

function ProviderRows({
  rows,
  workspaceNames,
  statuses,
  healthOf,
  tokens,
  onOpen,
}: {
  rows: readonly ServerRow[];
  workspaceNames: readonly string[] | undefined;
  statuses: IntegrationStatuses;
  healthOf: (server: string) => ConnectionHealth;
  tokens: readonly string[];
  onOpen: (provider: SettingsSubPage) => void;
}): React.JSX.Element | null {
  const first = rows[0];

  if (first === undefined) return null;
  const { provider } = first;

  return (
    <Stack gap={GAP.NONE}>
      <IntegrationLinkRow
        provider={provider}
        rows={rows}
        workspaceNames={workspaceNames}
        statuses={statuses}
        healthOf={healthOf}
        tokens={tokens}
        onOpen={() => onOpen(provider)}
      />
    </Stack>
  );
}

function PageNote({ children }: { children: string }): React.JSX.Element {
  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {children}
    </Text>
  );
}

function ConnectionRequestLine({
  workspace,
}: {
  workspace: Workspace | undefined;
}): React.JSX.Element {
  const openRequest = useOpenConnectionRequest();

  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {`${CONNECTION_REQUEST_WORDS.LEAD} `}
      <TextButton
        tone={TEXT_BUTTON_TONE.ACCENT}
        onClick={() =>
          openRequest(
            workspace === undefined ? undefined : { id: workspace.id, name: workspace.name },
          )
        }
      >
        {CONNECTION_REQUEST_WORDS.OPEN}
      </TextButton>
    </Text>
  );
}

function SearchedRows({
  filter,
  workspace,
  onOpen,
}: {
  filter: IntegrationsFilter | undefined;
  workspace: Workspace | undefined;
  onOpen: (provider: SettingsSubPage) => void;
}): React.JSX.Element {
  const [query, setQuery] = useState("");
  const shown = filter ?? { query, onQueryChange: setQuery };

  return (
    <>
      <FilterField filter={shown} />
      <IntegrationRows filter={shown} workspace={workspace} onOpen={onOpen} />
      <ConnectionRequestLine workspace={workspace} />
      <CustomMcpServersSection key={workspace?.id} workspaceId={workspace?.id} />
    </>
  );
}

function YourGitHub(): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const token = <GitHubTokenRow key={accountId} accountId={accountId} />;

  return <IntegrationProviderPage provider={GITHUB} underYou apart={token} />;
}

function AppPage({
  provider,
  workspace,
}: {
  provider: IntegrationProvider;
  workspace: Workspace | undefined;
}): React.JSX.Element {
  const yours =
    provider === INTEGRATION_PROVIDER.GITHUB ? (
      <YourGitHub />
    ) : (
      <IntegrationProviderPage provider={provider} underYou={workspace !== undefined} />
    );

  if (workspace === undefined) return yours;

  switch (provider) {
    case INTEGRATION_PROVIDER.SLACK:
      return <SlackAppPage key={workspace.id} workspace={workspace} />;
    case INTEGRATION_PROVIDER.GITHUB:
    case INTEGRATION_PROVIDER.LINEAR:
    case INTEGRATION_PROVIDER.SENTRY:
      return (
        <Fragment key={workspace.id}>
          <SettingsGroup title={SETTINGS_SCOPE_HEADING.YOU}>{yours}</SettingsGroup>
          <WorkspaceConnectionGroup workspace={workspace} provider={provider} />
        </Fragment>
      );
    default:
      return <IntegrationProviderPage provider={provider} />;
  }
}

const OPENS_NOTHING = () => undefined;

export function IntegrationsSection({
  signedIn,
  filter,
  workspace,
  sub,
  onSubChange = OPENS_NOTHING,
}: {
  signedIn: boolean;
  filter?: IntegrationsFilter | undefined;
  workspace?: Workspace | undefined;
  sub?: SettingsSubPage | undefined;
  onSubChange?: ((sub: SettingsSubPage | undefined) => void) | undefined;
}): React.JSX.Element {
  if (!signedIn) return <PageNote>{PAGE_LINE.SIGNED_OUT}</PageNote>;

  return (
    <ShownWorkspaceProvider value={workspace?.id}>
      <IntegrationStatusesProvider>
        {sub !== undefined && !isRepositorySubPage(sub) ? (
          <AppPage provider={sub} workspace={workspace} />
        ) : (
          <SearchedRows filter={filter} workspace={workspace} onOpen={onSubChange} />
        )}
      </IntegrationStatusesProvider>
    </ShownWorkspaceProvider>
  );
}
