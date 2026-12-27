import type { ServerRow } from "@repo/features/agent-servers-model";
import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_PURPOSE,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationProviderFromWire,
} from "@repo/features/integration-wire";
import { loadingWords } from "@repo/features/words";
import {
  ActionRow,
  ConfirmAsk,
  ConnectionRow,
  EmptyState,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { rowLines } from "../../../integrations/integration-lines.js";
import { disconnectAsked, useIntegrations } from "../../../integrations/use-integrations-page.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READING = loadingWords("the integrations");

const NO_BAR_TITLE = "";

type IntegrationsPage = ReturnType<typeof useIntegrations>["page"];

function OneAccount({
  row,
  page,
  connected,
}: {
  readonly row: ServerRow;
  readonly page: IntegrationsPage;
  readonly connected: boolean;
}) {
  const busy = page.busy.has(row.connection);
  const lines = rowLines(row, page.refusals.get(row.connection));

  const said =
    lines.length === 0 && connected
      ? [{ text: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED] }]
      : lines;

  const menu = page.menuOf(row, true);
  const disconnect = menu.find((each) => each.destructive === true);

  const acts = [
    page.actOf(row),
    page.addOf([row]),
    ...menu
      .filter((each) => each.destructive !== true)
      .map((each) => ({ label: each.label, disabled: busy, onPress: each.onPress })),
  ].filter((each) => each !== undefined);

  return (
    <SettingsForm>
      <ListSection footer={INTEGRATION_PURPOSE[row.provider]}>
        <ConnectionRow
          name={row.accountName ?? row.name}
          mark={INTEGRATION_MARK_ASSET[row.provider]}
          lines={said}
        />
      </ListSection>
      {acts.length === 0 ? null : (
        <ListSection>
          {acts.map((each) => (
            <ActionRow
              key={each.label}
              label={each.label}
              disabled={each.disabled}
              onPress={each.onPress}
            />
          ))}
        </ListSection>
      )}
      {disconnect === undefined ? null : (
        <ListSection>
          <ActionRow
            label={disconnect.label}
            destructive
            centered
            disabled={busy}
            onPress={disconnect.onPress}
          />
        </ListSection>
      )}
    </SettingsForm>
  );
}

function SeveralAccounts({
  provider,
  rows,
  page,
}: {
  readonly provider: IntegrationProvider;
  readonly rows: readonly ServerRow[];
  readonly page: IntegrationsPage;
}) {
  const add = page.addOf(rows);

  return (
    <SettingsForm>
      <ListSection
        title={`${INTEGRATION_NAME[provider]} accounts`}
        footer={INTEGRATION_PURPOSE[provider]}
      >
        {rows.map((row) => (
          <ConnectionRow
            key={row.connection}
            name={row.accountName ?? row.name}
            mark={INTEGRATION_MARK_ASSET[provider]}
            lines={rowLines(row, page.refusals.get(row.connection))}
            act={page.actOf(row)}
            menu={page.menuOf(row)}
          />
        ))}
      </ListSection>
      {add === undefined ? null : (
        <ListSection>
          <ActionRow label={add.label} disabled={add.disabled} onPress={add.onPress} />
        </ListSection>
      )}
    </SettingsForm>
  );
}

export default function IntegrationScreen() {
  const asks = useLocalSearchParams<{ provider: string }>();
  const provider = integrationProviderFromWire(asks.provider);
  const { statuses, page, rows, asked, setAsked } = useIntegrations();
  const own = rows.filter((row) => row.provider === provider);
  const only = own.length === 1 ? own[0] : undefined;

  useBackWhenGone(provider === undefined);

  const question = disconnectAsked(asked);

  if (statuses.answer === undefined || provider === undefined) {
    return (
      <>
        <Stack.Screen options={{ title: NO_BAR_TITLE }} />
        <Screen ground={SCREEN_GROUND.GROUPED}>
          {provider === undefined ? null : statuses.readFailed ? (
            <EmptyState
              title={INTEGRATIONS_PAGE_WORDS.READ_FAILED}
              symbol={GLYPH.FAILED}
              readFailed
              retry={page.retry}
            />
          ) : (
            <EmptyState title={READING} symbol={GLYPH.PLUG} loading />
          )}
        </Screen>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: INTEGRATION_NAME[provider] }} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {own.length === 0 ? (
          <SettingsForm>
            <ListSection>
              <ConnectionRow
                name={INTEGRATION_NAME[provider]}
                mark={INTEGRATION_MARK_ASSET[provider]}
                lines={[{ text: INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(INTEGRATION_NAME[provider]) }]}
              />
            </ListSection>
          </SettingsForm>
        ) : only === undefined ? (
          <SeveralAccounts provider={provider} rows={own} page={page} />
        ) : (
          <OneAccount
            row={only}
            page={page}
            connected={statuses.statusOf(only.connection) === INTEGRATION_STATUS.CONNECTED}
          />
        )}
      </Screen>
      <ConfirmAsk
        title={question?.title ?? ""}
        message={question?.body}
        act={question?.verb ?? ""}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          const asking = asked;
          setAsked(undefined);
          page.disconnect(asking);
        }}
      />
    </>
  );
}
