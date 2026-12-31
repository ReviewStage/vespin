import {
  connectAccountWords,
  INTEGRATION_ROW_WORDS,
  INTEGRATIONS_PAGE_WORDS,
  NO_ACCOUNT_WORDS,
  yourAccountWords,
} from "@repo/features/integration-settings-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_STATUS,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  type ConnectionLine,
  ConnectionRow,
  ListSection,
  LoadingRow,
  ReadFailedSection,
  ROW_GROUND,
} from "@repo/ui-native";
import type { ReactNode } from "react";
import { AppHeadSection } from "./app-head-section.js";
import { heldRows, rowLines } from "./integration-lines.js";
import type { useIntegrations } from "./use-integrations-page.js";
import type { useSlackReplies } from "./your-slack-section.js";

const ACCOUNTS = "Accounts";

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
  underYou,
}: {
  readonly provider: IntegrationProvider;
  readonly view: IntegrationsView;
  readonly underYou: boolean;
}) {
  const { page, statuses } = view;
  const { own, shown } = shownAccounts(view, provider);
  const first = underYou || shown.length > 0 ? undefined : own[0];
  const connect = first === undefined ? undefined : page.actOf(first);

  const act =
    connect === undefined
      ? page.addOf(shown)
      : { ...connect, label: connectAccountWords(provider) };

  return (
    <AppHeadSection
      provider={provider}
      act={statuses.answer === undefined ? undefined : act}
      refusal={first === undefined ? undefined : page.refusals.get(first.connection)}
    />
  );
}

export function AccountsSection({
  provider,
  view,
  underYou,
  replies,
  apart,
}: {
  readonly provider: IntegrationProvider;
  readonly view: IntegrationsView;
  readonly underYou: boolean;
  readonly replies?: ReturnType<typeof useSlackReplies> | undefined;
  readonly apart?: ReactNode;
}) {
  const { statuses, page } = view;
  const title = underYou ? SETTINGS_SCOPE_HEADING.YOU : ACCOUNTS;
  const yours = yourAccountWords(provider);

  if (statuses.answer === undefined) {
    return statuses.readFailed ? (
      <>
        <ReadFailedSection
          title={title}
          words={readFailedWords(`your ${yours}`)}
          onRetry={page.retry}
        />
        {apart === undefined ? null : <ListSection>{apart}</ListSection>}
      </>
    ) : (
      <ListSection title={title}>
        <LoadingRow words={READING} ground={apart === undefined ? undefined : ROW_GROUND.RAISED} />
        {apart}
      </ListSection>
    );
  }

  const { own, shown } = shownAccounts(view, provider);
  const first = own[0];

  if (shown.length > 0) {
    return (
      <ListSection title={title}>
        {shown.map((row) => {
          const lines = rowLines(row, page.refusals.get(row.connection));
          const fixed = underYou && shown.length === 1;

          return (
            <ConnectionRow
              key={row.connection}
              name={fixed ? yours : (row.accountName ?? row.name)}
              lines={
                fixed && row.accountName !== undefined
                  ? [{ text: row.accountName }, ...lines]
                  : lines
              }
              act={page.actOf(row)}
              menu={page.menuOf(row)}
            />
          );
        })}
        {apart}
      </ListSection>
    );
  }

  if (statuses.statusOf(provider) === INTEGRATION_STATUS.UNAVAILABLE) {
    if (apart !== undefined) {
      return (
        <ListSection title={title}>
          {replies === undefined ? (
            <ConnectionRow
              name={yours}
              lines={[{ text: INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(INTEGRATION_NAME[provider]) }]}
            />
          ) : null}
          {apart}
        </ListSection>
      );
    }

    if (replies?.connected === false) {
      return (
        <ListSection title={title}>
          <ConnectionRow
            name={yours}
            lines={problemLines(replies.moving.refusal)}
            act={{
              label: INTEGRATION_ROW_WORDS.CONNECT,
              disabled: replies.moving.running,
              onPress: replies.connect,
            }}
          />
        </ListSection>
      );
    }

    return (
      <ListSection
        title={title}
        footer={
          replies === undefined
            ? INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(INTEGRATION_NAME[provider])
            : NO_ACCOUNT_WORDS
        }
      >
        {null}
      </ListSection>
    );
  }

  if (!underYou || first === undefined) {
    return (
      <ListSection title={title} footer={NO_ACCOUNT_WORDS}>
        {null}
      </ListSection>
    );
  }

  const connect = page.actOf(first);

  return (
    <ListSection title={title}>
      <ConnectionRow
        name={yours}
        lines={
          connect === undefined
            ? [{ text: NO_ACCOUNT_WORDS }]
            : problemLines(page.refusals.get(first.connection))
        }
        act={connect}
      />
      {apart}
    </ListSection>
  );
}

function problemLines(refusal: string | undefined): readonly ConnectionLine[] {
  return refusal === undefined ? [] : [{ text: refusal, problem: true }];
}
