import type { BillingTokensAnswer } from "@repo/features/billing-wire";
import { modelLabel } from "@repo/features/model-label";
import { formatCompact, formatCount } from "@repo/features/number-format";
import { formatMonth } from "@repo/features/time-format";
import { countWords, readingWords, TERM } from "@repo/features/words";
import {
  SETTINGS_SKELETON_CONTROL,
  SettingsBlock,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { Fragment } from "react";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { DayStackChart, DayStackChartSkeleton } from "./usage-by-day.js";

const WORDS = {
  DAILY_CAPTION: "Tokens agents and their workers read and wrote each day, by model, in UTC.",
  modelsCaption: (month: string) => `What agents and their workers read and wrote in ${month}.`,
  membersCaption: (month: string) => `Each member's agents' tokens in ${month}.`,
  repositoriesCaption: (month: string) =>
    `Tokens in ${month} by the repository each agent was started on.`,
  agentsCaption: (month: string) => `The agents that read and wrote the most in ${month}.`,
  UNKNOWN_MODEL: "Unknown model",
  OTHER_MODELS: "Other models",
  NO_REPOSITORY: "No repository",
  UNTITLED: "Untitled agent",
  NONE: "No tokens",
  NONE_THIS_MONTH: "No tokens in this month.",
  READING: "tokens",
} as const;

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

type TokenRow = BillingTokensAnswer["rows"][number];

interface TokenCounts {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
}

interface TokenTotal extends TokenCounts {
  readonly turns: number;
}

const NO_TOKENS: TokenTotal = {
  turns: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
};

function tokensRead(total: TokenCounts): number {
  return total.inputTokens + total.outputTokens;
}

function totalsBy<Key>(
  rows: readonly TokenRow[],
  keyOf: (row: TokenRow) => Key,
): readonly (readonly [Key, TokenTotal])[] {
  const totals = new Map<Key, TokenTotal>();

  for (const row of rows) {
    const held = totals.get(keyOf(row)) ?? NO_TOKENS;

    totals.set(keyOf(row), {
      turns: held.turns + row.turns,
      inputTokens: held.inputTokens + row.inputTokens,
      outputTokens: held.outputTokens + row.outputTokens,
      cachedInputTokens: held.cachedInputTokens + row.cachedInputTokens,
    });
  }

  return [...totals.entries()].toSorted((a, b) => tokensRead(b[1]) - tokensRead(a[1]));
}

function modelName(model: string | null): string {
  return model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model);
}

function tokensWords(total: TokenCounts): string {
  return [
    `${formatCompact(total.inputTokens)} input`,
    `${formatCompact(total.outputTokens)} output`,
    `${formatCompact(total.cachedInputTokens)} cached`,
  ].join(" · ");
}

function modelWords(total: TokenTotal): string {
  return `${tokensWords(total)} · ${countWords(total.turns, TERM.TURN, { grouped: true })}`;
}

function totalWords(total: TokenCounts): string {
  return `${formatCompact(tokensRead(total))} tokens`;
}

function TokenTotalRow({
  label,
  detail,
  value,
}: {
  label: string;
  detail: string;
  value: string;
}): React.JSX.Element {
  return (
    <SettingsRow
      label={<ReplayMask>{label}</ReplayMask>}
      description={<ReplayMask>{detail}</ReplayMask>}
    >
      {() => (
        <SettingsRowValue>
          <ReplayMask>{value}</ReplayMask>
        </SettingsRowValue>
      )}
    </SettingsRow>
  );
}

function NoTokensRow(): React.JSX.Element {
  return (
    <SettingsRow label={WORDS.NONE}>
      {() => <SettingsRowValue>{formatCount(0)}</SettingsRowValue>}
    </SettingsRow>
  );
}

function ModelsSection({ answer }: { answer: BillingTokensAnswer }): React.JSX.Element {
  const models = totalsBy(answer.rows, (row) => row.model);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_TOKENS)}
      caption={WORDS.modelsCaption(formatMonth(answer.month))}
    >
      {models.length === 0 ? (
        <NoTokensRow />
      ) : (
        models.map(([model, total]) => (
          <Fragment key={model ?? "unknown"}>
            <TokenTotalRow
              label={modelName(model)}
              detail={modelWords(total)}
              value={totalWords(total)}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

function MembersSection({
  answer,
  nameOf,
}: {
  answer: BillingTokensAnswer;
  nameOf: (userId: string) => string;
}): React.JSX.Element {
  const members = totalsBy(answer.rows, (row) => row.userId);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_TOKEN_MEMBERS)}
      caption={WORDS.membersCaption(formatMonth(answer.month))}
    >
      {members.length === 0 ? (
        <NoTokensRow />
      ) : (
        members.map(([userId, total]) => (
          <Fragment key={userId}>
            <TokenTotalRow
              label={nameOf(userId)}
              detail={tokensWords(total)}
              value={totalWords(total)}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

function TokensByDaySection({ answer }: { answer: BillingTokensAnswer }): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_TOKENS_BY_DAY)}
      caption={WORDS.DAILY_CAPTION}
    >
      <SettingsBlock>
        <DayStackChart
          month={answer.month}
          generatedAt={answer.generatedAt}
          entries={answer.days.map((row) => ({ day: row.day, key: row.model, value: row.tokens }))}
          nameOf={modelName}
          restLabel={WORDS.OTHER_MODELS}
          emptyWords={WORDS.NONE_THIS_MONTH}
          tick={formatCompact}
          valueFormatter={formatCount}
        />
      </SettingsBlock>
    </SettingsSection>
  );
}

function RepositoriesSection({ answer }: { answer: BillingTokensAnswer }): React.JSX.Element {
  const rows = answer.repositories.toSorted(
    (a, b) =>
      Number(a.repository === null) - Number(b.repository === null) ||
      tokensRead(b) - tokensRead(a),
  );

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_TOKEN_REPOSITORIES)}
      caption={WORDS.repositoriesCaption(formatMonth(answer.month))}
    >
      {rows.length === 0 ? (
        <NoTokensRow />
      ) : (
        rows.map((row) => (
          <Fragment key={row.repository ?? "none"}>
            <TokenTotalRow
              label={row.repository ?? WORDS.NO_REPOSITORY}
              detail={tokensWords(row)}
              value={totalWords(row)}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

function AgentsSection({
  answer,
  nameOf,
}: {
  answer: BillingTokensAnswer;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_TOKEN_AGENTS)}
      caption={WORDS.agentsCaption(formatMonth(answer.month))}
    >
      {answer.agents.length === 0 ? (
        <NoTokensRow />
      ) : (
        answer.agents.map((row) => (
          <Fragment key={row.agentId}>
            <TokenTotalRow
              label={row.title ?? WORDS.UNTITLED}
              detail={[
                row.repository ?? WORDS.NO_REPOSITORY,
                nameOf?.(row.userId),
                tokensWords(row),
              ]
                .filter((part) => part !== undefined)
                .join(" · ")}
              value={totalWords(row)}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

export function UsageTokensSections({
  answer,
  nameOf,
}: {
  answer: BillingTokensAnswer;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  return (
    <>
      <TokensByDaySection answer={answer} />
      <ModelsSection answer={answer} />
      {nameOf === undefined ? null : <MembersSection answer={answer} nameOf={nameOf} />}
      <RepositoriesSection answer={answer} />
      <AgentsSection answer={answer} nameOf={nameOf} />
    </>
  );
}

export function UsageTokensSkeleton(): React.JSX.Element {
  return (
    <>
      <SettingsSection
        {...settingsSectionHead(SECTION.USAGE_TOKENS_BY_DAY)}
        caption={WORDS.DAILY_CAPTION}
      >
        <SettingsBlock>
          <DayStackChartSkeleton />
        </SettingsBlock>
      </SettingsSection>
      <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />
    </>
  );
}
