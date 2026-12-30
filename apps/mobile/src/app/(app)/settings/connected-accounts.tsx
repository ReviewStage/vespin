import { CONNECTION_REQUEST_WORDS, FEEDBACK_KIND } from "@repo/features/feedback";
import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { loadingWords } from "@repo/features/words";
import { integrationGroups } from "@repo/settings/integration-groups";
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
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { CustomMcpSection } from "../../../integrations/custom-mcp-section.js";
import { appWords } from "../../../integrations/integration-lines.js";
import { useCustomMcpServers } from "../../../integrations/use-custom-mcp-servers.js";
import { useIntegrations } from "../../../integrations/use-integrations-page.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useTasksWorkspace } from "../../../tasks/tasks-workspace.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READING = loadingWords("the integrations");

const INTEGRATIONS_SYMBOL = GLYPH.PLUG;

export default function IntegrationsScreen() {
  const router = useRouter();
  const { statuses, page, listed, integrations } = useIntegrations();
  const workspace = useTasksWorkspace();
  const [query, setQuery] = useState("");

  const found = integrationGroups(listed, query, { workspace, integrations }).filter(
    (group) => group.apps.length > 0,
  );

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

  const body =
    statuses.answer === undefined ? (
      statuses.readFailed ? (
        <SettingsForm privateContent>
          <ReadFailedSection words={INTEGRATIONS_PAGE_WORDS.READ_FAILED} onRetry={page.retry} />
          {custom}
        </SettingsForm>
      ) : (
        <EmptyState title={READING} symbol={INTEGRATIONS_SYMBOL} loading />
      )
    ) : searching && found.length === 0 && custom === null ? (
      <EmptyState
        title={INTEGRATIONS_PAGE_WORDS.NO_MATCH(query)}
        symbol={GLYPH.SEARCH}
        action={request}
      />
    ) : (
      <SettingsForm privateContent>
        {listed.length === 0 ? (
          <ListSection footer={INTEGRATIONS_PAGE_WORDS.NONE_OFFERED}>{null}</ListSection>
        ) : null}
        {found.map((group) => (
          <ListSection key={group.heading ?? ""} title={group.heading} count={group.apps.length}>
            {group.apps.map(({ rows: own, workspaceNames }) => {
              const provider = own[0]?.provider;

              return provider === undefined ? null : (
                <ConnectionRow
                  key={provider}
                  name={INTEGRATION_NAME[provider]}
                  mark={INTEGRATION_MARK_ASSET[provider]}
                  {...appWords(own, statuses, page.refusals, workspaceNames)}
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
