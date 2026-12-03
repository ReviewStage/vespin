/**
 * usage-tokens.tsx -- Settings › Billing's Tokens by model and Tokens by member: the tokens the picked month's agents and their workers used.
 *
 * Both are the month Usage by day picked (`billing.tokens`), every settled
 * turn's recorded tokens summed: by model, each with its input, output, and
 * cached input and how many turns ran on it, and, to an owner or admin, by
 * member, its tokens alone. The counts are exact. Their dollars are an estimate at the model
 * catalog's list prices, marked ≈, since tokens run on members' own plans
 * and keys and we charge nothing for them; a model the catalog names no
 * price for reads Not priced, and a member's total says when part of it is
 * not priced. Any other member reads their own tokens alone. Names and
 * figures are a member's own, so session replay masks them.
 */

import type { BillingTokensAnswer } from "@repo/features/billing-wire";
import { modelLabel } from "@repo/features/model-label";
import { formatCompact, formatCount } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatMonth } from "@repo/features/time-format";
import { countWords, readingWords, TERM } from "@repo/features/words";
import {
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import { billingTokensQuery, dollarsOf } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

/** The words the sections say. */
const WORDS = {
  modelsCaption: (month: string) =>
    `What agents and their workers read and wrote in ${month}. ≈ is an estimate at list price: tokens run on members' own plans and keys.`,
  membersCaption: (month: string) => `Each member's agents' tokens in ${month}.`,
  UNKNOWN_MODEL: "Unknown model",
  NOT_PRICED: "Not priced",
  PART_NOT_PRICED: "part not priced",
  NONE: "No tokens",
  READING: "tokens",
  READ_FAILED: "Tokens could not be read.",
} as const;

/** A row while the month's tokens are read: its words, its counts, and its estimate. */
const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

type TokenRow = BillingTokensAnswer["rows"][number];

/** Several rows' counts and estimate summed: the estimate of those priced, and whether any was not. */
interface TokenTotal {
  readonly turns: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly pricedMicroUsd: number;
  readonly anyPriced: boolean;
  readonly anyUnpriced: boolean;
}

const NO_TOKENS: TokenTotal = {
  turns: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  pricedMicroUsd: 0,
  anyPriced: false,
  anyUnpriced: false,
};

/** The rows summed into one total per key, the most tokens first. */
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
      pricedMicroUsd: held.pricedMicroUsd + (row.listPriceMicroUsd ?? 0),
      anyPriced: held.anyPriced || row.listPriceMicroUsd !== null,
      anyUnpriced: held.anyUnpriced || row.listPriceMicroUsd === null,
    });
  }

  return [...totals.entries()].toSorted(
    (a, b) => b[1].inputTokens + b[1].outputTokens - (a[1].inputTokens + a[1].outputTokens),
  );
}

/** What a total's tokens were: input, output, and cached input, compact. */
function tokensWords(total: TokenTotal): string {
  return [
    `${formatCompact(total.inputTokens)} input`,
    `${formatCompact(total.outputTokens)} output`,
    `${formatCompact(total.cachedInputTokens)} cached`,
  ].join(" · ");
}

/**
 * A model's tokens and the turns that ran on it. Note that a member's total
 * says no turns, because a turn that changed model counts once on each, so
 * a sum over models would count it twice.
 */
function modelWords(total: TokenTotal): string {
  return `${tokensWords(total)} · ${countWords(total.turns, TERM.TURN, { grouped: true })}`;
}

/** A total's estimate at list price, marked ≈, or Not priced where none of it has a price. */
function estimateWords(total: TokenTotal): string {
  return total.anyPriced ? `≈ ${dollarsOf(total.pricedMicroUsd)}` : WORDS.NOT_PRICED;
}

/** A row of tokens: its name, its counts, and its estimate, all masked as a member's own. */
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

/** A section's line where the month has no tokens. */
function NoTokensRow(): React.JSX.Element {
  return (
    <SettingsRow label={WORDS.NONE}>
      {() => <SettingsRowValue>{formatCount(0)}</SettingsRowValue>}
    </SettingsRow>
  );
}

/** Tokens by model: each model's month, the most tokens first. */
function ModelsSection({ answer }: { answer: BillingTokensAnswer }): React.JSX.Element {
  const models = totalsBy(answer.rows, (row) => row.model);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_TOKENS)}
      caption={WORDS.modelsCaption(formatMonth(answer.month))}
    >
      {models.length === 0 ? (
        <NoTokensRow />
      ) : (
        models.map(([model, total]) => (
          <Fragment key={model ?? "unknown"}>
            <TokenTotalRow
              label={model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model)}
              detail={modelWords(total)}
              value={estimateWords(total)}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

/** Tokens by member, for an owner or admin: each member's month, the most tokens first, saying where part of it has no price. */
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
      {...settingsSectionHead(SECTION.BILLING_TOKEN_MEMBERS)}
      caption={WORDS.membersCaption(formatMonth(answer.month))}
    >
      {members.length === 0 ? (
        <NoTokensRow />
      ) : (
        members.map(([userId, total]) => (
          <Fragment key={userId}>
            <TokenTotalRow
              label={nameOf(userId)}
              detail={
                total.anyPriced && total.anyUnpriced
                  ? `${tokensWords(total)} · ${WORDS.PART_NOT_PRICED}`
                  : tokensWords(total)
              }
              value={estimateWords(total)}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

/**
 * Tokens by model, and Tokens by member to an owner or admin, over the month
 * Usage by day picked, this one where none is. `nameOf` names a member to an
 * owner or admin; a member's tokens are all their own, so it is left out.
 */
export function UsageTokensSections({
  workspaceId,
  month,
  manages,
  nameOf,
}: {
  workspaceId: string;
  month: string | undefined;
  manages: boolean;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  const tokens = useQuery(billingTokensQuery(workspaceId, month, manages));

  if (tokens.data === undefined && tokens.isError) {
    return (
      <SettingsSection {...settingsSectionHead(SECTION.BILLING_TOKENS)}>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={tokens.error}
          onRetry={() => void tokens.refetch()}
        />
      </SettingsSection>
    );
  }

  if (tokens.data === undefined) {
    return <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  return (
    <>
      <ModelsSection answer={tokens.data} />
      {nameOf === undefined ? null : <MembersSection answer={tokens.data} nameOf={nameOf} />}
    </>
  );
}
