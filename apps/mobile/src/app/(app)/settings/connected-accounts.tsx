import {
  foundProviderGroups,
  SERVER_ROW,
  type ServerRow,
} from "@repo/features/agent-servers-model";
import { CONNECTION_REQUEST_WORDS, FEEDBACK_KIND } from "@repo/features/feedback";
import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { loadingWords } from "@repo/features/words";
import {
  ConnectionRow,
  EmptyState,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { appLines, rowLines } from "../../../integrations/integration-lines.js";
import { opensPage, useIntegrations } from "../../../integrations/use-integrations-page.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READING = loadingWords("the integrations");

const INTEGRATIONS_SYMBOL = GLYPH.PLUG;

const CONNECTS: ReadonlySet<ServerRow["kind"]> = new Set([
  SERVER_ROW.CONNECT,
  SERVER_ROW.RECONNECT,
  SERVER_ROW.TRY_AGAIN,
]);

function IntegrationRow({
  row,
  page,
}: {
  readonly row: ServerRow;
  readonly page: ReturnType<typeof useIntegrations>["page"];
}) {
  const act = page.actOf(row);
  const lines = rowLines(row, page.refusals.get(row.connection));
  const mark = INTEGRATION_MARK_ASSET[row.provider];

  if (act !== undefined && CONNECTS.has(row.kind)) {
    return (
      <ConnectionRow
        name={row.name}
        mark={mark}
        lines={lines}
        goes={PUSH_ROW_GOES.OUT}
        onOpen={() => {
          if (!act.disabled) act.onPress();
        }}
      />
    );
  }

  return (
    <ConnectionRow name={row.name} mark={mark} lines={lines} act={act} menu={page.menuOf(row)} />
  );
}

export default function IntegrationsScreen() {
  const router = useRouter();
  const { statuses, page, rows } = useIntegrations();
  const [query, setQuery] = useState("");
  const found = foundProviderGroups(rows, query);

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
        <EmptyState
          title={INTEGRATIONS_PAGE_WORDS.READ_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={page.retry}
        />
      ) : (
        <EmptyState title={READING} symbol={INTEGRATIONS_SYMBOL} loading />
      )
    ) : rows.length === 0 ? (
      <EmptyState
        title={INTEGRATIONS_PAGE_WORDS.NONE_OFFERED}
        symbol={INTEGRATIONS_SYMBOL}
        action={request}
      />
    ) : found.length === 0 ? (
      <EmptyState
        title={INTEGRATIONS_PAGE_WORDS.NO_MATCH(query)}
        symbol={GLYPH.SEARCH}
        action={request}
      />
    ) : (
      <SettingsForm>
        {found.map((group) => (
          <ListSection
            key={group.heading ?? ""}
            title={group.heading}
            count={group.providers.length}
          >
            {group.providers.map((own) => {
              const provider = own[0]?.provider;

              return provider !== undefined && opensPage(own, statuses) ? (
                <ConnectionRow
                  key={provider}
                  name={INTEGRATION_NAME[provider]}
                  mark={INTEGRATION_MARK_ASSET[provider]}
                  lines={appLines(provider, own, statuses, page.refusals)}
                  onOpen={() => open(provider)}
                />
              ) : (
                own.map((row) => <IntegrationRow key={row.connection} row={row} page={page} />)
              );
            })}
          </ListSection>
        ))}
        <ListSection footer={CONNECTION_REQUEST_WORDS.LEAD}>
          <PushRow label={request.label} goes={PUSH_ROW_GOES.PAGE} onPress={request.onPress} />
        </ListSection>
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
