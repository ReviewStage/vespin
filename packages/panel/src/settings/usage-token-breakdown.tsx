import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingTokenSource,
  type BillingTokensAnswer,
  PRIVATE_WORK,
} from "@repo/features/billing-wire";
import { type DayRange, sameRange } from "@repo/features/day-range";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { encodeMention, MENTION_KIND, type Mention } from "@repo/features/mention-link";
import { catalogIdOf, modelLabel, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { formatCompact, formatCount, formatPercent } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { countWords, loadingWords, TERM } from "@repo/features/words";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  GAP,
  type RepositoryPictures,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  SettingsRowMark,
  SettingsRowMeter,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  usePhoneSettingsRows,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { HarnessMark } from "../harness-mark.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { linkChip } from "../tasks/mention-chip.js";
import { useMentionDoors } from "../tasks/task-mentions-context.js";
import { ChoiceRow } from "./choice-row.js";
import { IncludeAgentsRow, USAGE_OF } from "./include-agents-row.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import {
  NoFilteredUsage,
  resetFiltersLabel,
  type UsageFilterNames,
  usageFiltered,
} from "./usage-filters.js";
import {
  formatEstimatedUsd,
  matchesProvider,
  SOURCE_LABEL,
  sumListPriceMicroUsd,
} from "./usage-format.js";
import { UsageRepositoryMark } from "./usage-repository-mark.js";

const BREAKDOWN = {
  MODEL: "model",
  REPOSITORY: "repository",
  SOURCE: "source",
  MANAGER: "manager",
  AGENT: "agent",
  MEMBER: "member",
} as const;

type Breakdown = (typeof BREAKDOWN)[keyof typeof BREAKDOWN];

const BREAKDOWN_LABEL = {
  [BREAKDOWN.MODEL]: "Model",
  [BREAKDOWN.REPOSITORY]: "Repository",
  [BREAKDOWN.SOURCE]: "Source",
  [BREAKDOWN.MANAGER]: "Manager",
  [BREAKDOWN.AGENT]: "Agent",
  [BREAKDOWN.MEMBER]: "Member",
} as const satisfies Record<Breakdown, string>;

const SOURCE_NOUN = {
  [BILLING_TOKEN_SOURCE.INTERACTIVE]: TERM.AGENT,
  [BILLING_TOKEN_SOURCE.MANAGER]: TERM.MANAGER,
  [BILLING_TOKEN_SOURCE.AUTOMATION]: TERM.AGENT,
} as const satisfies Record<BillingTokenSource, (typeof TERM)[keyof typeof TERM]>;

const WORDS = {
  SWITCH: "Break tokens down by",
  GROUP_BY: "Group by",
  UNKNOWN_MODEL: "Unknown model",
  NO_REPOSITORY: "No repository",
  UNTITLED: "Untitled agent",
  UNTITLED_MANAGER: "Untitled manager",
  NONE: "No tokens",
  READING: "tokens",
  MANAGERS_READ_FAILED: "Couldn't load usage by manager.",
  merged: (count: number) => `${formatCount(count)} merged`,
  unpriced: (tokens: number) => `${formatCompact(tokens)} unpriced`,
  cached: (share: string) => `${share} cached`,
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
  readonly listPriceMicroUsd: number | null;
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
  readonly listPriceMicroUsd?: number | null | undefined;
}

interface Named {
  readonly workspaceStep: string;
  readonly nameOf: ((userId: string) => string) | undefined;
  readonly pictures: RepositoryPictures;
}

function tokensOf(counts: TokenCounts): number {
  return counts.inputTokens + counts.outputTokens;
}

function cachedWords(counts: TokenCounts): string | undefined {
  if (counts.inputTokens === 0) return undefined;

  return WORDS.cached(
    formatPercent(Math.min(counts.cachedInputTokens, counts.inputTokens) / counts.inputTokens),
  );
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
  const grouped = new Map<Key, TokenRow[]>();

  for (const row of rows) {
    const key = keyOf(row);
    const list = grouped.get(key);

    if (list === undefined) grouped.set(key, [row]);
    else list.push(row);
  }

  return [...grouped.entries()]
    .map(([key, list]): readonly [Key, ModelTotal] => [
      key,
      {
        turns: list.reduce((sum, row) => sum + row.turns, 0),
        inputTokens: list.reduce((sum, row) => sum + row.inputTokens, 0),
        outputTokens: list.reduce((sum, row) => sum + row.outputTokens, 0),
        cachedInputTokens: list.reduce((sum, row) => sum + row.cachedInputTokens, 0),
        listPriceMicroUsd: sumListPriceMicroUsd(list),
      },
    ])
    .toSorted((a, b) => tokensOf(b[1]) - tokensOf(a[1]));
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

function SourceMark({ source }: { source: BillingTokenSource }): React.JSX.Element {
  return (
    <SettingsRowMark>
      {source === BILLING_TOKEN_SOURCE.MANAGER ? (
        <GLYPH.MANAGER />
      ) : source === BILLING_TOKEN_SOURCE.AUTOMATION ? (
        <EntityGlyph kind={ENTITY_KIND.AUTOMATION} />
      ) : (
        <EntityGlyph kind={ENTITY_KIND.AGENT} />
      )}
    </SettingsRowMark>
  );
}

function modelLines(rows: readonly TokenRow[]): readonly ShareLine[] {
  return totalsBy(rows, (row) => row.model).map(([model, total]) => ({
    key: model ?? WORDS.UNKNOWN_MODEL,
    mark: <ModelMark model={model} />,
    label: model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model),
    detail: detailOf([countWords(total.turns, TERM.TURN, { grouped: true }), cachedWords(total)]),
    tokens: tokensOf(total),
    listPriceMicroUsd: total.listPriceMicroUsd,
  }));
}

function repositoryLines(
  answer: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
  pictures: RepositoryPictures,
): readonly ShareLine[] {
  const counts = new Map(activity?.repositories.map((row) => [row.repository, row]));

  return answer.repositories
    .toSorted(
      (a, b) =>
        Number(a.repository === null) - Number(b.repository === null) || tokensOf(b) - tokensOf(a),
    )
    .map((row) => ({
      key: row.repository ?? WORDS.NO_REPOSITORY,
      mark: <UsageRepositoryMark row={row} pictures={pictures} />,
      label: row.privateWork === true ? PRIVATE_WORK : (row.repository ?? WORDS.NO_REPOSITORY),
      detail: detailOf([...activityWords(counts.get(row.repository)), cachedWords(row)]),
      tokens: tokensOf(row),
    }));
}

function sourceLines(answer: BillingTokensAnswer): readonly ShareLine[] {
  return (answer.sources ?? [])
    .toSorted((a, b) => tokensOf(b) - tokensOf(a))
    .map((row) => ({
      key: row.source,
      mark: <SourceMark source={row.source} />,
      label: SOURCE_LABEL[row.source],
      detail: detailOf([
        countWords(row.agents, SOURCE_NOUN[row.source], { grouped: true }),
        countWords(row.turns, TERM.TURN, { grouped: true }),
        cachedWords(row),
      ]),
      tokens: tokensOf(row),
    }));
}

function agentLines(
  answer: BillingTokensAnswer,
  named: Named,
  member: string | undefined,
): readonly ShareLine[] {
  const agents =
    member === undefined ? answer.agents : answer.agents.filter((row) => row.userId === member);

  return agents.map((row) => ({
    key: row.agentId,
    mark: undefined,
    label:
      row.privateWork === true ? (
        PRIVATE_WORK
      ) : (
        <MentionName
          mention={{ kind: MENTION_KIND.AGENT, agentId: row.agentId }}
          name={row.title ?? WORDS.UNTITLED}
          workspaceStep={named.workspaceStep}
        />
      ),
    detail: detailOf([
      row.privateWork === true ? undefined : (row.repository ?? WORDS.NO_REPOSITORY),
      member === undefined ? named.nameOf?.(row.userId) : undefined,
      cachedWords(row),
    ]),
    tokens: tokensOf(row),
  }));
}

function managerLines(
  answer: BillingTokensAnswer,
  named: Named,
  member: string | undefined,
  includeAgents: boolean,
): readonly ShareLine[] {
  return (answer.managers ?? []).map((row) => ({
    key: row.agentId,
    mark: undefined,
    label:
      row.privateWork === true ? (
        PRIVATE_WORK
      ) : (
        <MentionName
          mention={{ kind: MENTION_KIND.AGENT, agentId: row.agentId }}
          name={row.title ?? WORDS.UNTITLED_MANAGER}
          workspaceStep={named.workspaceStep}
        />
      ),
    detail: detailOf([
      includeAgents ? countWords(row.agents, TERM.AGENT, { grouped: true }) : undefined,
      row.privateWork === true && member === undefined ? named.nameOf?.(row.userId) : undefined,
      cachedWords(row),
      row.unpricedTokens === 0 ? undefined : WORDS.unpriced(row.unpricedTokens),
    ]),
    tokens: tokensOf(row),
    listPriceMicroUsd: row.listPriceMicroUsd,
  }));
}

function memberLines(
  rows: readonly TokenRow[],
  activity: BillingActivityAnswer | undefined,
  named: Named,
  nameOf: (userId: string) => string,
): readonly ShareLine[] {
  const counts = new Map(activity?.members.map((row) => [row.userId, row]));

  return totalsBy(rows, (row) => row.userId).map(([userId, total]) => ({
    key: userId,
    mark: undefined,
    label: (
      <MentionName
        mention={{ kind: MENTION_KIND.PERSON, userId }}
        name={nameOf(userId)}
        workspaceStep={named.workspaceStep}
      />
    ),
    detail: detailOf([...activityWords(counts.get(userId)), cachedWords(total)]),
    tokens: tokensOf(total),
    listPriceMicroUsd: total.listPriceMicroUsd,
  }));
}

function linesOf(
  breakdown: Exclude<Breakdown, typeof BREAKDOWN.MANAGER>,
  answer: BillingTokensAnswer,
  rows: readonly TokenRow[],
  activity: BillingActivityAnswer | undefined,
  named: Named,
  member: string | undefined,
): readonly ShareLine[] {
  switch (breakdown) {
    case BREAKDOWN.MODEL:
      return modelLines(rows);
    case BREAKDOWN.REPOSITORY:
      return repositoryLines(answer, activity, named.pictures);
    case BREAKDOWN.SOURCE:
      return sourceLines(answer);
    case BREAKDOWN.AGENT:
      return agentLines(answer, named, member);
    case BREAKDOWN.MEMBER:
      return named.nameOf === undefined ? [] : memberLines(rows, activity, named, named.nameOf);
  }
}

function ShareRow({ line, total }: { line: ShareLine; total: number }): React.JSX.Element {
  const share = total === 0 ? null : line.tokens / total;

  return (
    <SettingsRow
      leading={line.mark}
      label={<ReplayPrivate>{line.label}</ReplayPrivate>}
      description={
        <>
          <ReplayPrivate>{line.detail}</ReplayPrivate>
          <SettingsRowMeter value={(share ?? 0) * 100} />
        </>
      }
    >
      {() => (
        <SettingsRowValue>
          <ReplayPrivate>
            {line.listPriceMicroUsd === undefined ? (
              WORDS.value(line.tokens, formatPercent(share))
            ) : (
              <Stack gap={GAP.NONE}>
                <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.LABEL}>
                  {WORDS.value(line.tokens, formatPercent(share))}
                </Text>
                <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                  {formatEstimatedUsd(line.listPriceMicroUsd)}
                </Text>
              </Stack>
            )}
          </ReplayPrivate>
        </SettingsRowValue>
      )}
    </SettingsRow>
  );
}

function NoTokensRow({
  names,
  onResetFilters,
}: {
  names: UsageFilterNames;
  onResetFilters?: (() => void) | undefined;
}): React.JSX.Element {
  const filtered = usageFiltered(names);

  return (
    <SettingsRow label={filtered ? <NoFilteredUsage {...names} /> : WORDS.NONE}>
      {() =>
        !filtered || onResetFilters === undefined ? (
          <SettingsRowValue>{formatCount(0)}</SettingsRowValue>
        ) : (
          <Button
            variant={BUTTON_VARIANT.SUBTLE}
            size={BUTTON_SIZE.COMPACT}
            onClick={onResetFilters}
          >
            {resetFiltersLabel(names)}
          </Button>
        )
      }
    </SettingsRow>
  );
}

function ManagerRows({
  workspaceId,
  range,
  manages,
  member,
  provider,
  named,
  against,
  total,
  includeAgents,
  onIncludeAgents,
}: {
  workspaceId: string;
  range: DayRange;
  manages: boolean;
  member: string | undefined;
  provider: ModelProvider | undefined;
  named: Named;
  against: DayRange;
  total: number;
  includeAgents: boolean;
  onIncludeAgents: (included: boolean) => void;
}): React.JSX.Element {
  const read = useQuery(
    billingTokensQuery(workspaceId, range, manages, member, provider, undefined, includeAgents),
  );

  const data = read.data !== undefined && sameRange(read.data, against) ? read.data : undefined;
  const lines = data === undefined ? [] : managerLines(data, named, member, includeAgents);

  return (
    <>
      <IncludeAgentsRow
        of={USAGE_OF.MANAGERS}
        included={includeAgents}
        onChange={onIncludeAgents}
      />
      {data === undefined ? (
        read.isError ? (
          <ReadFailed
            line={WORDS.MANAGERS_READ_FAILED}
            surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
            error={read.error}
            onRetry={() => void read.refetch()}
          />
        ) : (
          <UsageTokenBreakdownSkeleton />
        )
      ) : lines.length === 0 ? (
        <NoTokensRow names={{}} />
      ) : (
        lines.map((line) => <ShareRow key={line.key} line={line} total={total} />)
      )}
    </>
  );
}

export function UsageTokenBreakdown({
  workspaceId,
  workspaceStep,
  range,
  manages,
  member,
  memberName,
  provider,
  providerName,
  manager,
  managerName,
  includeAgents,
  onIncludeAgents,
  answer,
  nameOf,
  onResetFilters,
}: {
  workspaceId: string;
  workspaceStep: string;
  range: DayRange;
  manages: boolean;
  member?: string | undefined;
  memberName?: string | undefined;
  provider?: ModelProvider | undefined;
  providerName?: string | undefined;
  manager?: string | undefined;
  managerName?: string | undefined;
  includeAgents: boolean;
  onIncludeAgents: (included: boolean) => void;
  answer: BillingTokensAnswer | undefined;
  nameOf: ((userId: string) => string) | undefined;
  onResetFilters?: (() => void) | undefined;
}): React.JSX.Element {
  const phone = usePhoneSettingsRows();
  const [chosen, setChosen] = useState<Breakdown>(BREAKDOWN.MODEL);

  const agentsCounted = manager === undefined || includeAgents;

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, range, manages, member, manager),
    enabled: agentsCounted,
  });

  const pictures = useRepositoryPictures();

  if (answer === undefined) return <UsageTokenBreakdownSkeleton />;

  const activityRead =
    agentsCounted &&
    provider === undefined &&
    activity.data !== undefined &&
    sameRange(activity.data, { from: answer.from, to: answer.to })
      ? activity.data
      : undefined;

  const offered = Object.values(BREAKDOWN).filter(
    (each) =>
      (each !== BREAKDOWN.MEMBER || (nameOf !== undefined && member === undefined)) &&
      (each !== BREAKDOWN.MANAGER ||
        ((answer.managers ?? []).length > 0 && manager === undefined)) &&
      (each !== BREAKDOWN.SOURCE || answer.sources !== undefined),
  );

  const breakdown = offered.includes(chosen) ? chosen : BREAKDOWN.MODEL;

  const rows = answer.rows.filter(
    (row) =>
      (member === undefined || row.userId === member) && matchesProvider(row.model, provider),
  );

  const named = { workspaceStep, nameOf, pictures };

  const lines =
    breakdown === BREAKDOWN.MANAGER
      ? []
      : linesOf(breakdown, answer, rows, activityRead, named, member);

  const total =
    breakdown === BREAKDOWN.SOURCE
      ? lines.reduce((sum, line) => sum + line.tokens, 0)
      : rows.reduce((sum, row) => sum + tokensOf(row), 0);

  const breakdowns = offered.map((each) => ({ value: each, label: BREAKDOWN_LABEL[each] }));

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_BREAKDOWN)}
      action={
        phone ? undefined : (
          <ChoiceBar
            label={WORDS.SWITCH}
            items={breakdowns}
            value={breakdown}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            size={CHOICE_BAR_SIZE.COMPACT}
            onChange={setChosen}
          />
        )
      }
    >
      {phone ? (
        <ChoiceRow
          label={WORDS.GROUP_BY}
          items={breakdowns}
          value={breakdown}
          onChange={setChosen}
        />
      ) : null}
      {breakdown === BREAKDOWN.MANAGER ? (
        <ManagerRows
          workspaceId={workspaceId}
          range={range}
          manages={manages}
          member={member}
          provider={provider}
          named={named}
          against={answer}
          total={total}
          includeAgents={includeAgents}
          onIncludeAgents={onIncludeAgents}
        />
      ) : lines.length === 0 ? (
        <NoTokensRow
          names={{ memberName, managerName, providerName }}
          onResetFilters={onResetFilters}
        />
      ) : (
        lines.map((line) => <ShareRow key={line.key} line={line} total={total} />)
      )}
    </SettingsSection>
  );
}

function UsageTokenBreakdownSkeleton(): React.JSX.Element {
  return <SettingsRowsSkeleton label={loadingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
}
