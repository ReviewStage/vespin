import {
  foundProviderGroups,
  namedServers,
  type ServerRow,
  serverRows,
} from "@repo/features/agent-servers-model";
import { CONNECTION_REQUEST_WORDS } from "@repo/features/feedback";
import { type ConnectionHealth, connectionHealth } from "@repo/features/integration-health";
import { integrationFound, integrationLines } from "@repo/features/integration-search";
import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, SIGNED_OUT_WORDS } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import { isRepositorySubPage, type SettingsSubPage } from "@repo/settings/settings-views";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  GAP,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SearchField,
  SettingsEmpty,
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
import { useRef, useState } from "react";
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
import { focusSearchField } from "../search-field.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { CustomMcpServersSection } from "./custom-mcp-servers.js";
import { IntegrationProviderPage } from "./integration-provider-page.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { WorkspaceSlackRow } from "./workspace-integrations.js";
import { useConnectedSlacks, YourSlackSection } from "./your-slack-section.js";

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

const WORKSPACE_SLACK_LINES = [
  SETTINGS_SECTIONS[SECTION.WORKSPACE_SLACK].head,
  ...integrationLines(INTEGRATION_PROVIDER.SLACK),
];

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

function IntegrationRows({
  filter,
  workspace,
  onOpen,
  onOpenWorkspaceSlack,
}: {
  filter: IntegrationsFilter;
  workspace: Workspace | undefined;
  onOpen: (provider: SettingsSubPage) => void;
  onOpenWorkspaceSlack: () => void;
}): React.JSX.Element {
  const statuses = useIntegrationStatuses();
  const connectedSlacks = useConnectedSlacks();
  const { held: workspaceIntegrations } = useLiveRead(workspaceIntegrationsQuery(workspace?.id));

  const { reads, retry } = useIntegrationToolReads(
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
  const found = foundProviderGroups(rows, query);

  const yourSlackShown =
    connectedSlacks.length > 0 && integrationFound(INTEGRATION_PROVIDER.SLACK, tokens);

  const workspaceSlackShown =
    (workspaceIntegrations.standing === HELD_STANDING.NEVER_FAILED ||
      heldValue(workspaceIntegrations)?.slack.configured === true) &&
    matchesTokens(WORKSPACE_SLACK_LINES, tokens);

  const slackShown = yourSlackShown || workspaceSlackShown;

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
      {rows.length === 0 && !slackShown ? (
        <SettingsEmpty>{PAGE_LINE.NONE_OFFERED}</SettingsEmpty>
      ) : null}
      {rows.length > 0 && found.length === 0 && !slackShown ? <NoMatchNote query={query} /> : null}
      {workspace !== undefined && workspaceSlackShown ? (
        <SettingsSection {...settingsSectionHead(SECTION.WORKSPACE_SLACK)}>
          <WorkspaceSlackRow
            key={workspace.id}
            workspace={workspace}
            onOpen={onOpenWorkspaceSlack}
          />
        </SettingsSection>
      ) : null}
      {yourSlackShown ? <YourSlackSection connected={connectedSlacks} /> : null}
      {found.map((group) => (
        <SettingsSection
          key={group.heading ?? "unread"}
          {...settingsSectionHead(SECTION.INTEGRATIONS_GROUP, { group: group.heading })}
        >
          {group.providers.map((own) => (
            <ProviderRows
              key={own[0]?.provider}
              rows={own}
              statuses={statuses}
              healthOf={healthOf}
              tokens={tokens}
              onRetryTools={retry}
              onOpen={onOpen}
            />
          ))}
        </SettingsSection>
      ))}
    </Stack>
  );
}

function ProviderRows({
  rows,
  statuses,
  healthOf,
  tokens,
  onRetryTools,
  onOpen,
}: {
  rows: readonly ServerRow[];
  statuses: IntegrationStatuses;
  healthOf: (server: string) => ConnectionHealth;
  tokens: readonly string[];
  onRetryTools: (server: string) => void;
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
        statuses={statuses}
        healthOf={healthOf}
        tokens={tokens}
        onRetryTools={onRetryTools}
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
  onOpenWorkspaceSlack,
}: {
  filter: IntegrationsFilter | undefined;
  workspace: Workspace | undefined;
  onOpen: (provider: SettingsSubPage) => void;
  onOpenWorkspaceSlack: () => void;
}): React.JSX.Element {
  const [query, setQuery] = useState("");
  const shown = filter ?? { query, onQueryChange: setQuery };

  return (
    <>
      <FilterField filter={shown} />
      <IntegrationRows
        filter={shown}
        workspace={workspace}
        onOpen={onOpen}
        onOpenWorkspaceSlack={onOpenWorkspaceSlack}
      />
      <ConnectionRequestLine workspace={workspace} />
      <CustomMcpServersSection key={workspace?.id} workspaceId={workspace?.id} />
    </>
  );
}

const OPENS_NOTHING = () => undefined;

export function IntegrationsSection({
  signedIn,
  filter,
  workspace,
  sub,
  onSubChange = OPENS_NOTHING,
  onOpenWorkspaceSlack = OPENS_NOTHING,
}: {
  signedIn: boolean;
  filter?: IntegrationsFilter | undefined;
  workspace?: Workspace | undefined;
  sub?: SettingsSubPage | undefined;
  onSubChange?: ((sub: SettingsSubPage | undefined) => void) | undefined;
  onOpenWorkspaceSlack?: (() => void) | undefined;
}): React.JSX.Element {
  if (!signedIn) return <PageNote>{PAGE_LINE.SIGNED_OUT}</PageNote>;

  return (
    <ShownWorkspaceProvider value={workspace?.id}>
      <IntegrationStatusesProvider>
        {sub !== undefined && !isRepositorySubPage(sub) ? (
          <IntegrationProviderPage provider={sub} />
        ) : (
          <SearchedRows
            filter={filter}
            workspace={workspace}
            onOpen={onSubChange}
            onOpenWorkspaceSlack={onOpenWorkspaceSlack}
          />
        )}
      </IntegrationStatusesProvider>
    </ShownWorkspaceProvider>
  );
}
