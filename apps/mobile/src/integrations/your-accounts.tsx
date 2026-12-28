import {
  connectAccountWords,
  INTEGRATIONS_PAGE_WORDS,
  NO_ACCOUNT_WORDS,
} from "@repo/features/integration-settings-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_STATUS,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { loadingWords } from "@repo/features/words";
import { ConnectionRow, ListSection, LoadingRow, ReadFailedSection } from "@repo/ui-native";
import type { ReactNode } from "react";
import { AppHeadSection } from "./app-head-section.js";
import { heldRows, rowLines } from "./integration-lines.js";
import type { useIntegrations } from "./use-integrations-page.js";
import type { useSlackReplies } from "./your-slack-section.js";

const READING = loadingWords("the integrations");

type IntegrationsView = ReturnType<typeof useIntegrations>;

function shownAccounts({ statuses, rows }: IntegrationsView, provider: IntegrationProvider) {
  const own = rows.filter((row) => row.provider === provider);

  const shown =
    heldRows(own, statuses).length > 0
      ? own
      : own.filter((row) => statuses.signIns.get(row.connection) !== undefined);

  return { own, shown };
}

export function AccountsHead({
  provider,
  view,
  replies,
}: {
  readonly provider: IntegrationProvider;
  readonly view: IntegrationsView;
  readonly replies?: ReturnType<typeof useSlackReplies> | undefined;
}) {
  const { page, statuses } = view;
  const { own, shown } = shownAccounts(view, provider);
  const first = own[0];

  if (statuses.statusOf(provider) === INTEGRATION_STATUS.UNAVAILABLE) {
    const act =
      replies?.connected === false
        ? {
            label: connectAccountWords(provider),
            disabled: replies.moving.running,
            onPress: replies.connect,
          }
        : undefined;

    return <AppHeadSection provider={provider} act={act} refusal={replies?.moving.refusal} />;
  }

  const connect = first === undefined || shown.length > 0 ? undefined : page.actOf(first);

  const act =
    connect === undefined
      ? page.addOf(shown)
      : { ...connect, label: connectAccountWords(provider) };

  const refusal =
    first === undefined || shown.length > 0 ? undefined : page.refusals.get(first.connection);

  return (
    <AppHeadSection
      provider={provider}
      act={statuses.answer === undefined ? undefined : act}
      refusal={refusal}
    />
  );
}

export function AccountsSection({
  title,
  provider,
  view,
  apart,
  offeredApart = false,
}: {
  readonly title: string;
  readonly provider: IntegrationProvider;
  readonly view: IntegrationsView;
  readonly apart?: ReactNode;
  readonly offeredApart?: boolean | undefined;
}) {
  const { statuses, page } = view;

  if (statuses.answer === undefined) {
    return statuses.readFailed ? (
      <ReadFailedSection
        title={title}
        words={INTEGRATIONS_PAGE_WORDS.READ_FAILED}
        onRetry={page.retry}
      />
    ) : (
      <ListSection title={title}>
        <LoadingRow words={READING} />
      </ListSection>
    );
  }

  const { shown } = shownAccounts(view, provider);

  const unoffered = statuses.statusOf(provider) === INTEGRATION_STATUS.UNAVAILABLE && !offeredApart;

  const none = unoffered
    ? INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(INTEGRATION_NAME[provider])
    : NO_ACCOUNT_WORDS;

  const empty = shown.length === 0 && (apart === undefined || apart === null);

  return (
    <ListSection title={title} footer={empty ? none : undefined}>
      {shown.map((row) => (
        <ConnectionRow
          key={row.connection}
          name={row.accountName ?? row.name}
          lines={rowLines(row, page.refusals.get(row.connection))}
          act={page.actOf(row)}
          menu={page.menuOf(row)}
        />
      ))}
      {apart}
    </ListSection>
  );
}
