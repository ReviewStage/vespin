import type { BillingActivityAnswer, BillingTokensAnswer } from "@repo/features/billing-wire";
import { type DayRange, sameRange } from "@repo/features/day-range";
import { encodeMention, MENTION_KIND, type Mention } from "@repo/features/mention-link";
import { catalogIdOf, modelLabel, providerOf } from "@repo/features/model-label";
import { formatCompact, formatCount, formatPercent } from "@repo/features/number-format";
import { countWords, readingWords, TERM } from "@repo/features/words";
import {
  AVATAR_SIZE,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  HarnessMark,
  NoRepositoryGlyph,
  RepositoryPicture,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  SettingsRowMark,
  SettingsRowMeter,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { billingActivityQuery } from "../billing.js";
import { useRepositoryPictures } from "../repository-pictures.js";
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
  CAPTION: "Tokens agents and their workers read and wrote in the days picked above.",
  AGENTS_CAPTION: "The agents that read and wrote the most in the days picked above.",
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
  mark: SETTINGS_ROW_MARK_WIDTH,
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
  readonly mark: ReactNode;
  readonly label: ReactNode;
  readonly detail: string;
  readonly tokens: number;
}

interface Named {
  readonly workspaceStep: string;
  readonly nameOf: ((userId: string) => string) | undefined;
  readonly pictures: boolean;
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

function ModelMark({ model }: { model: string | null }): React.JSX.Element {
  const provider = model === null ? undefined : providerOf(catalogIdOf(model));

  return (
    <SettingsRowMark>
      {provider === undefined ? <GLYPH.MODEL /> : <HarnessMark provider={provider} />}
    </SettingsRowMark>
  );
}

function RepositoryMark({
  repository,
  pictures,
}: {
  repository: string | null;
  pictures: boolean;
}): React.JSX.Element {
  return (
    <SettingsRowMark>
      {repository === null ? (
        <NoRepositoryGlyph />
      ) : (
        <RepositoryPicture repository={repository} pictures={pictures} size={AVATAR_SIZE.ROW} />
      )}
    </SettingsRowMark>
  );
}

function modelLines(answer: BillingTokensAnswer): readonly ShareLine[] {
  return totalsBy(answer.rows, (row) => row.model).map(([model, total]) => ({
    key: model ?? WORDS.UNKNOWN_MODEL,
    mark: <ModelMark model={model} />,
    label: model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model),
    detail: detailOf([countsWords(total), countWords(total.turns, TERM.TURN, { grouped: true })]),
    tokens: tokensOf(total),
  }));
}

function repositoryLines(
  answer: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
  pictures: boolean,
): readonly ShareLine[] {
  const counts = new Map(activity?.repositories.map((row) => [row.repository, row]));

  return answer.repositories
    .toSorted(
      (a, b) =>
        Number(a.repository === null) - Number(b.repository === null) || tokensOf(b) - tokensOf(a),
    )
    .map((row) => ({
      key: row.repository ?? WORDS.NO_REPOSITORY,
      mark: <RepositoryMark repository={row.repository} pictures={pictures} />,
      label: row.repository ?? WORDS.NO_REPOSITORY,
      detail: detailOf([...activityWords(counts.get(row.repository)), countsWords(row)]),
      tokens: tokensOf(row),
    }));
}

function agentLines(answer: BillingTokensAnswer, named: Named): readonly ShareLine[] {
  return answer.agents.map((row) => ({
    key: row.agentId,
    mark: undefined,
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
    mark: undefined,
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
      return repositoryLines(answer, activity, named.pictures);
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
      leading={line.mark}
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
  range,
  manages,
  answer,
  nameOf,
}: {
  workspaceId: string;
  workspaceStep: string;
  range: DayRange;
  manages: boolean;
  answer: BillingTokensAnswer;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<Breakdown>(BREAKDOWN.MODEL);
  const activity = useQuery(billingActivityQuery(workspaceId, range, manages));
  const pictures = useRepositoryPictures();

  const activityRead =
    activity.data !== undefined && sameRange(activity.data, { from: answer.from, to: answer.to })
      ? activity.data
      : undefined;

  const offered = Object.values(BREAKDOWN).filter(
    (each) => each !== BREAKDOWN.MEMBER || nameOf !== undefined,
  );

  const breakdown = offered.includes(chosen) ? chosen : BREAKDOWN.MODEL;
  const lines = linesOf(breakdown, answer, activityRead, { workspaceStep, nameOf, pictures });
  const total = answer.rows.reduce((sum, row) => sum + tokensOf(row), 0);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_BREAKDOWN)}
      caption={breakdown === BREAKDOWN.AGENT ? WORDS.AGENTS_CAPTION : WORDS.CAPTION}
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
