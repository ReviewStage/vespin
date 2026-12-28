import { foundProviderGroups } from "@repo/features/agent-servers-model";
import { CONNECTION_REQUEST_WORDS, FEEDBACK_KIND } from "@repo/features/feedback";
import { integrationFound } from "@repo/features/integration-search";
import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { loadingWords } from "@repo/features/words";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  ConnectionRow,
  EmptyState,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  ReadFailedSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { CustomMcpSection } from "../../../integrations/custom-mcp-section.js";
import { appWords } from "../../../integrations/integration-lines.js";
import { useCustomMcpServers } from "../../../integrations/use-custom-mcp-servers.js";
import { useIntegrations } from "../../../integrations/use-integrations-page.js";
import {
  selectWorkspaceIntegrations,
  useConnectedSlacks,
  YourSlackSection,
} from "../../../integrations/your-slack-section.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { ServicePageRow } from "../../../workspace-services.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READING = loadingWords("the integrations");

const INTEGRATIONS_SYMBOL = GLYPH.PLUG;

export default function IntegrationsScreen() {
  const router = useRouter();
  const { statuses, page, rows } = useIntegrations();
  const [query, setQuery] = useState("");
  const connectedSlacks = useConnectedSlacks();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const { data: held } = useQuery({ ...appStateQuery, select: selectWorkspaceIntegrations });
  const slack = chosen === undefined ? undefined : held?.[chosen.id]?.rows?.slack;
  const found = foundProviderGroups(rows, query);
  const servers = useCustomMcpServers();
  const tokens = searchTokens(query);
  const searching = tokens.length > 0;

  const foundServers = servers.data?.servers.filter((server) =>
    matchesTokens([server.name], tokens),
  );

  const custom =
    searching && foundServers?.length === 0 ? null : (
      <CustomMcpSection
        read={
          foundServers === undefined ? servers : { ...servers, data: { servers: foundServers } }
        }
      />
    );

  const slackFound = integrationFound(INTEGRATION_PROVIDER.SLACK, tokens);
  const yourSlackShown = connectedSlacks.length > 0 && slackFound;
  const workspaceSlackShown = slack?.configured === true && slackFound;
  const slackShown = yourSlackShown || workspaceSlackShown;

  const open = (provider: IntegrationProvider) =>
    router.push({ pathname: SETTINGS_ROUTE.INTEGRATION, params: { provider } });

  const request = {
    label: CONNECTION_REQUEST_WORDS.OPEN,
    onPress: () =>
      router.push({
        pathname: SETTINGS_ROUTE.FEEDBACK,
        params: { kind: FEEDBACK_KIND.CONNECTION },
      }),
  };

  const slackSections = (
    <>
      {chosen !== undefined && workspaceSlackShown ? (
        <ListSection title={SETTINGS_SECTIONS[SECTION.WORKSPACE_SLACK].head}>
          <ServicePageRow
            key={chosen.id}
            workspace={chosen}
            service={INTEGRATION_PROVIDER.SLACK}
            connected={slack.team !== undefined}
          />
        </ListSection>
      ) : null}
      {yourSlackShown ? <YourSlackSection connected={connectedSlacks} /> : null}
    </>
  );

  const body =
    statuses.answer === undefined ? (
      statuses.readFailed ? (
        <SettingsForm privateContent>
          <ReadFailedSection words={INTEGRATIONS_PAGE_WORDS.READ_FAILED} onRetry={page.retry} />
          {slackSections}
          {custom}
        </SettingsForm>
      ) : (
        <EmptyState title={READING} symbol={INTEGRATIONS_SYMBOL} loading />
      )
    ) : searching && found.length === 0 && custom === null && !slackShown ? (
      <EmptyState
        title={INTEGRATIONS_PAGE_WORDS.NO_MATCH(query)}
        symbol={GLYPH.SEARCH}
        action={request}
      />
    ) : (
      <SettingsForm privateContent>
        {rows.length === 0 && !slackShown ? (
          <ListSection footer={INTEGRATIONS_PAGE_WORDS.NONE_OFFERED}>{null}</ListSection>
        ) : null}
        {slackSections}
        {found.map((group) => (
          <ListSection
            key={group.heading ?? ""}
            title={group.heading}
            count={group.providers.length}
          >
            {group.providers.map((own) => {
              const provider = own[0]?.provider;

              return provider === undefined ? null : (
                <ConnectionRow
                  key={provider}
                  name={INTEGRATION_NAME[provider]}
                  mark={INTEGRATION_MARK_ASSET[provider]}
                  {...appWords(own, statuses, page.refusals)}
                  onOpen={() => open(provider)}
                />
              );
            })}
          </ListSection>
        ))}
        <ListSection footer={CONNECTION_REQUEST_WORDS.LEAD}>
          <PushRow label={request.label} goes={PUSH_ROW_GOES.PAGE} onPress={request.onPress} />
        </ListSection>
        {custom}
      </SettingsForm>
    );

  return (
    <>
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={INTEGRATIONS_PAGE_WORDS.SEARCH}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>
    </>
  );
}
