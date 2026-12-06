import type { BillingActivityAnswer, BillingTokensAnswer } from "@repo/features/billing-wire";
import { encodeMention, MENTION_KIND, type Mention } from "@repo/features/mention-link";
import { modelLabel } from "@repo/features/model-label";
import { formatCompact, formatCount, formatPercent } from "@repo/features/number-format";
import { formatMonth } from "@repo/features/time-format";
import { countWords, readingWords, TERM } from "@repo/features/words";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  SettingsRowMeter,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { billingActivityQuery } from "../billing.js";
import { linkChip } from "../tasks/mention-chip.js";
import { useMentionDoors } from "../tasks/task-mentions.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const BREAKDOWN = {
  MODEL: "model",
  REPOSITORY: "repository",
  AGENT: "agent",
  MEMBER: "member",
} as const;

type Breakdown = (typeof BREAKDOWN)[keyof typeof BREAKDOWN];

const BREAKDOWN_LABEL = {
  [BREAKDOWN.MODEL]: "Model",
  [BREAKDOWN.REPOSITORY]: "Repository",
  [BREAKDOWN.AGENT]: "Agent",
  [BREAKDOWN.MEMBER]: "Member",
} as const satisfies Record<Breakdown, string>;

const WORDS = {
  SWITCH: "Break tokens down by",
  caption: (month: string) => `Tokens agents and their workers read and wrote in ${month}.`,
  agentsCaption: (month: string) => `The agents that read and wrote the most in ${month}.`,
  UNKNOWN_MODEL: "Unknown model",
  NO_REPOSITORY: "No repository",
  UNTITLED: "Untitled agent",
  NONE: "No tokens",
  READING: "tokens",
  merged: (count: number) => `${formatCount(count)} merged`,
  value: (tokens: number, share: string) => `${formatCompact(tokens)} · ${share}`,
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

interface ModelTotal extends TokenCounts {
  readonly turns: number;
}

interface ActivityCounts {
  readonly agentsStarted: number;
  readonly pullRequestsMerged: number;
}

interface ShareLine {
  readonly key: string;
  readonly label: ReactNode;
  readonly detail: string;
  readonly tokens: number;
}

interface Named {
  readonly workspaceStep: string;
  readonly nameOf: ((userId: string) => string) | undefined;
}

const NO_TOKENS: ModelTotal = { turns: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };

function tokensOf(counts: TokenCounts): number {
  return counts.inputTokens + counts.outputTokens;
}

function countsWords(counts: TokenCounts): string {
  return [
    `${formatCompact(counts.inputTokens)} input`,
    `${formatCompact(counts.outputTokens)} output`,
    `${formatCompact(counts.cachedInputTokens)} cached`,
  ].join(" · ");
}

function activityWords(counts: ActivityCounts | undefined): readonly string[] {
  if (counts === undefined) return [];

  return [
    countWords(counts.agentsStarted, TERM.AGENT, { grouped: true }),
    WORDS.merged(counts.pullRequestsMerged),
  ];
}

function detailOf(parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined).join(" · ");
}

function totalsBy<Key>(
  rows: readonly TokenRow[],
  keyOf: (row: TokenRow) => Key,
): readonly (readonly [Key, ModelTotal])[] {
  const totals = new Map<Key, ModelTotal>();

  for (const row of rows) {
    const held = totals.get(keyOf(row)) ?? NO_TOKENS;

    totals.set(keyOf(row), {
      turns: held.turns + row.turns,
      inputTokens: held.inputTokens + row.inputTokens,
      outputTokens: held.outputTokens + row.outputTokens,
      cachedInputTokens: held.cachedInputTokens + row.cachedInputTokens,
    });
  }

  return [...totals.entries()].toSorted((a, b) => tokensOf(b[1]) - tokensOf(a[1]));
}

function MentionName({
  mention,
  name,
  workspaceStep,
}: {
  mention: Mention;
  name: string;
  workspaceStep: string;
}): ReactNode {
  const doors = useMentionDoors();
  const target = encodeMention(mention, { workspace: workspaceStep, repository: null });

  return linkChip(target, `@${name}`, doors) ?? name;
}

function modelLines(answer: BillingTokensAnswer): readonly ShareLine[] {
  return totalsBy(answer.rows, (row) => row.model).map(([model, total]) => ({
    key: model ?? WORDS.UNKNOWN_MODEL,
    label: model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model),
    detail: detailOf([countsWords(total), countWords(total.turns, TERM.TURN, { grouped: true })]),
    tokens: tokensOf(total),
  }));
}

function repositoryLines(
  answer: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
): readonly ShareLine[] {
  const counts = new Map(activity?.repositories.map((row) => [row.repository, row]));

  return answer.repositories
    .toSorted(
      (a, b) =>
        Number(a.repository === null) - Number(b.repository === null) || tokensOf(b) - tokensOf(a),
    )
    .map((row) => ({
      key: row.repository ?? WORDS.NO_REPOSITORY,
      label: row.repository ?? WORDS.NO_REPOSITORY,
      detail: detailOf([...activityWords(counts.get(row.repository)), countsWords(row)]),
      tokens: tokensOf(row),
    }));
}

function agentLines(answer: BillingTokensAnswer, named: Named): readonly ShareLine[] {
  return answer.agents.map((row) => ({
    key: row.agentId,
    label: (
      <MentionName
        mention={{ kind: MENTION_KIND.AGENT, agentId: row.agentId }}
        name={row.title ?? WORDS.UNTITLED}
        workspaceStep={named.workspaceStep}
      />
    ),
    detail: detailOf([
      row.repository ?? WORDS.NO_REPOSITORY,
      named.nameOf?.(row.userId),
      countsWords(row),
    ]),
    tokens: tokensOf(row),
  }));
}

function memberLines(
  answer: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
  named: Named,
  nameOf: (userId: string) => string,
): readonly ShareLine[] {
  const counts = new Map(activity?.members.map((row) => [row.userId, row]));

  return totalsBy(answer.rows, (row) => row.userId).map(([userId, total]) => ({
    key: userId,
    label: (
      <MentionName
        mention={{ kind: MENTION_KIND.PERSON, userId }}
        name={nameOf(userId)}
        workspaceStep={named.workspaceStep}
      />
    ),
    detail: detailOf([...activityWords(counts.get(userId)), countsWords(total)]),
    tokens: tokensOf(total),
  }));
}

function linesOf(
  breakdown: Breakdown,
  answer: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
  named: Named,
): readonly ShareLine[] {
  switch (breakdown) {
    case BREAKDOWN.MODEL:
      return modelLines(answer);
    case BREAKDOWN.REPOSITORY:
      return repositoryLines(answer, activity);
    case BREAKDOWN.AGENT:
      return agentLines(answer, named);
    case BREAKDOWN.MEMBER:
      return named.nameOf === undefined ? [] : memberLines(answer, activity, named, named.nameOf);
  }
}

function ShareRow({ line, total }: { line: ShareLine; total: number }): React.JSX.Element {
  const share = total === 0 ? null : line.tokens / total;

  return (
    <SettingsRow
      label={<ReplayMask>{line.label}</ReplayMask>}
      description={
        <>
          <ReplayMask>{line.detail}</ReplayMask>
          <SettingsRowMeter value={(share ?? 0) * 100} />
        </>
      }
    >
      {() => (
        <SettingsRowValue>
          <ReplayMask>{WORDS.value(line.tokens, formatPercent(share))}</ReplayMask>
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

export function UsageTokenBreakdown({
  workspaceId,
  workspaceStep,
  month,
  manages,
  answer,
  nameOf,
}: {
  workspaceId: string;
  workspaceStep: string;
  month: string | undefined;
  manages: boolean;
  answer: BillingTokensAnswer;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<Breakdown>(BREAKDOWN.MODEL);
  const activity = useQuery(billingActivityQuery(workspaceId, month, manages));
  const activityRead = activity.data?.month === answer.month ? activity.data : undefined;

  const offered = Object.values(BREAKDOWN).filter(
    (each) => each !== BREAKDOWN.MEMBER || nameOf !== undefined,
  );

  const breakdown = offered.includes(chosen) ? chosen : BREAKDOWN.MODEL;
  const lines = linesOf(breakdown, answer, activityRead, { workspaceStep, nameOf });
  const total = answer.rows.reduce((sum, row) => sum + tokensOf(row), 0);
  const shownMonth = formatMonth(answer.month);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_BREAKDOWN)}
      caption={
        breakdown === BREAKDOWN.AGENT ? WORDS.agentsCaption(shownMonth) : WORDS.caption(shownMonth)
      }
      action={
        <ChoiceBar
          label={WORDS.SWITCH}
          items={offered.map((each) => ({ value: each, label: BREAKDOWN_LABEL[each] }))}
          value={breakdown}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          size={CHOICE_BAR_SIZE.COMPACT}
          onChange={setChosen}
        />
      }
    >
      {lines.length === 0 ? (
        <NoTokensRow />
      ) : (
        lines.map((line) => <ShareRow key={line.key} line={line} total={total} />)
      )}
    </SettingsSection>
  );
}

export function UsageTokenBreakdownSkeleton(): React.JSX.Element {
  return <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
}
