import type { AdminHarnessReliability } from "@repo/features/admin-answer-wire";
import type { AdminCost, AdminCostHarness } from "@repo/features/admin-cost-wire";
import { ADMIN_RELIABILITY_WINDOWS } from "@repo/features/admin-wire";
import { AGENT_RUNTIME, type AgentRuntime } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { formatCompact, formatCount, formatPercent, formatUsd } from "@repo/features/number-format";
import { readFailedWords } from "@repo/features/words";
import { Card, QuietWords, TEXT_TONE, Text } from "@repo/ui";
import {
  createDataTableColumnHelper,
  DATA_TABLE_COLUMN_KIND,
  DATA_TABLE_MIN_WIDTH,
  DataTable,
  DataTableSkeleton,
} from "@repo/ui/data-table";
import { useQuery } from "@tanstack/react-query";
import { useAdminDoors } from "../admin-doors.js";
import { adminAgentsQuery, useAdminSignOut } from "../admin-queries.js";
import {
  type AdminRosterChoice,
  type AdminScreenShell,
  type AdminWindowChoice,
  adminReadView,
} from "../admin-read-view.js";
import { AGENT_FAILURES_SERIES, agentFailureRows } from "../charts/agent-failures.js";
import { BreakdownChart, BreakdownChartSkeleton } from "../charts/breakdown-chart.js";
import { CHART_PAIR_EVEN } from "../charts/chart-frame.js";
import { AdminSection, STAT_LAYOUT, StatCards, type StatSpec } from "../charts/stat-card.js";
import { AdminViewOptions, windowWords } from "../chrome/controls.js";
import { PageNote } from "../chrome/notes.js";
import { AdminPage } from "../chrome/page-header.js";
import { PageSkeleton } from "../chrome/page-skeleton.js";
import { reliabilityWindow, windowedReadQuery } from "../routing.js";

const AGENTS_ERROR = readFailedWords("agents");

const AGENTS_NOTE =
  "Coding agents' runs, failures, and list-price cost by the harness that ran them. A run is one turn of an agent's own; a worker's tokens count toward the agent it ran inside.";

const RUNTIME_LABEL = {
  [AGENT_RUNTIME.CLAUDE_CODE]: HARNESS_SPEC[AGENT_RUNTIME.CLAUDE_CODE].name,
  [AGENT_RUNTIME.CODEX]: HARNESS_SPEC[AGENT_RUNTIME.CODEX].name,
  [AGENT_RUNTIME.CURSOR]: HARNESS_SPEC[AGENT_RUNTIME.CURSOR].name,
  [AGENT_RUNTIME.GEMINI]: HARNESS_SPEC[AGENT_RUNTIME.GEMINI].name,
  [AGENT_RUNTIME.RETIRED]: "Retired runtime",
} as const satisfies Record<AgentRuntime, string>;

const NO_RUNTIME_LABEL = "Not recorded";

const HARNESS_SKELETON_ROWS = 3;

const NO_FIGURE = "—";

interface AgentsRead {
  cost: AdminCost;
  harnesses: readonly AdminHarnessReliability[];
  databaseReachable: boolean;
}

interface HarnessRow {
  runtime: AgentRuntime | null;
  reliability: AdminHarnessReliability | undefined;
  cost: AdminCostHarness | undefined;
}

function runtimeLabel(runtime: AgentRuntime | null): string {
  return runtime === null ? NO_RUNTIME_LABEL : RUNTIME_LABEL[runtime];
}

function harnessRows(read: AgentsRead): HarnessRow[] {
  const runtimes = new Set<AgentRuntime | null>([
    ...read.harnesses.map((harness) => harness.runtime),
    ...read.cost.byHarness.map((harness) => harness.runtime),
  ]);

  return [...runtimes]
    .map((runtime) => ({
      runtime,
      reliability: read.harnesses.find((harness) => harness.runtime === runtime),
      cost: read.cost.byHarness.find((harness) => harness.runtime === runtime),
    }))
    .sort(
      (left, right) =>
        (right.reliability?.runs.total ?? 0) - (left.reliability?.runs.total ?? 0) ||
        (right.cost?.spendUsd ?? 0) - (left.cost?.spendUsd ?? 0),
    );
}

function failedShare(row: HarnessRow): number | null {
  const runs = row.reliability?.runs;

  return runs === undefined || runs.total === 0 ? null : runs.failed / runs.total;
}

const HARNESS_COLUMN = {
  HARNESS: "harness",
  RUNS: "runs",
  FAILED: "failed",
  SPEND: "spend",
  PER_RUN: "per-run",
  TOKENS: "tokens",
} as const;

const column = createDataTableColumnHelper<HarnessRow>();

const HARNESS_COLUMNS = column.columns([
  column.display({
    id: HARNESS_COLUMN.HARNESS,
    header: "Harness",
    cell: ({ row: { original: row } }) => runtimeLabel(row.runtime),
  }),
  column.display({
    id: HARNESS_COLUMN.RUNS,
    header: "Runs",
    meta: { kind: DATA_TABLE_COLUMN_KIND.NUMERIC },
    cell: ({ row: { original: row } }) => formatCount(row.reliability?.runs.total ?? 0),
  }),
  column.display({
    id: HARNESS_COLUMN.FAILED,
    header: "Failed",
    meta: { kind: DATA_TABLE_COLUMN_KIND.NUMERIC },
    cell: ({ row: { original: row } }) => formatPercent(failedShare(row), 1),
  }),
  column.display({
    id: HARNESS_COLUMN.SPEND,
    header: "List-price cost",
    meta: { kind: DATA_TABLE_COLUMN_KIND.NUMERIC },
    cell: ({ row: { original: row } }) => {
      if (row.cost === undefined) return <QuietWords>No tokens</QuietWords>;

      return row.cost.spendUsd === null ? (
        <QuietWords>Unpriced</QuietWords>
      ) : (
        formatUsd(row.cost.spendUsd)
      );
    },
  }),
  column.display({
    id: HARNESS_COLUMN.PER_RUN,
    header: "Per run",
    meta: { kind: DATA_TABLE_COLUMN_KIND.NUMERIC },
    cell: ({ row: { original: row } }) => {
      const runs = row.reliability?.runs.total ?? 0;
      const spend = row.cost?.spendUsd ?? null;

      return runs === 0 || spend === null ? NO_FIGURE : formatUsd(spend / runs);
    },
  }),
  column.display({
    id: HARNESS_COLUMN.TOKENS,
    header: "Tokens",
    meta: { kind: DATA_TABLE_COLUMN_KIND.NUMERIC },
    cell: ({ row: { original: row } }) =>
      formatCompact((row.cost?.pricedTokens ?? 0) + (row.cost?.unpricedTokens ?? 0)),
  }),
]);

const sumRuns = (read: AgentsRead, part: "failed" | "total") =>
  read.harnesses.reduce((total, harness) => total + harness.runs[part], 0);

function sumSpend(read: AgentsRead): number | null {
  const priced = read.cost.byHarness.flatMap((harness) =>
    harness.spendUsd === null ? [] : [harness.spendUsd],
  );

  if (priced.length === 0 && read.cost.byHarness.length > 0) return null;

  return priced.reduce((total, spend) => total + spend, 0);
}

const sumUnpriced = (read: AgentsRead) =>
  read.cost.byHarness.reduce((total, harness) => total + harness.unpricedTokens, 0);

function spendHint(read: AgentsRead): string {
  const runs = sumRuns(read, "total");
  const spend = sumSpend(read);
  const unpriced = sumUnpriced(read);

  const perRun =
    runs === 0 || spend === null ? "no cost per run" : `${formatUsd(spend / runs)} per run`;

  return unpriced === 0 ? perRun : `${perRun} · plus ${formatCompact(unpriced)} unpriced tokens`;
}

const AGENTS_STATS: readonly StatSpec<AgentsRead>[] = [
  {
    key: "runs",
    label: () => "Runs",
    value: (read) => formatCount(sumRuns(read, "total")),
    hint: (read) => `${read.harnesses.length} harnesses ran agents`,
  },
  {
    key: "failed",
    label: () => "Runs failed",
    value: (read) => {
      const total = sumRuns(read, "total");

      return formatPercent(total === 0 ? null : sumRuns(read, "failed") / total, 1);
    },
    hint: (read) => `${formatCount(sumRuns(read, "failed"))} runs`,
  },
  {
    key: "spend",
    label: () => "List-price cost",
    value: (read) => {
      const spend = sumSpend(read);

      return spend === null ? NO_FIGURE : formatUsd(spend);
    },
    hint: spendHint,
  },
];

function AgentsSections({ read }: { read: AgentsRead | undefined }): React.JSX.Element {
  const rows = read === undefined ? [] : harnessRows(read);

  if (read !== undefined && !read.databaseReachable) {
    return (
      <AdminSection>
        <PageNote>{AGENTS_NOTE}</PageNote>
        <Card>
          <Text tone={TEXT_TONE.MUTED}>
            The database did not answer its probe, so no agent run could be counted.
          </Text>
        </Card>
      </AdminSection>
    );
  }

  return (
    <>
      <AdminSection>
        <PageNote>{AGENTS_NOTE}</PageNote>
        <StatCards layout={STAT_LAYOUT.GROUP} stats={AGENTS_STATS} data={read} />
      </AdminSection>

      <AdminSection title="By harness">
        {read === undefined ? (
          <DataTableSkeleton
            label="Agents by harness"
            columns={HARNESS_COLUMNS}
            rows={HARNESS_SKELETON_ROWS}
            minWidth={DATA_TABLE_MIN_WIDTH.MEDIUM}
          />
        ) : (
          <DataTable
            label="Agents by harness"
            columns={HARNESS_COLUMNS}
            rows={rows}
            getRowId={(row) => row.runtime ?? NO_RUNTIME_LABEL}
            empty="No coding agent ran in this window."
            minWidth={DATA_TABLE_MIN_WIDTH.MEDIUM}
          />
        )}
      </AdminSection>

      <AdminSection title="Why runs failed">
        <div className={CHART_PAIR_EVEN}>
          {read === undefined
            ? Object.values(RUNTIME_LABEL)
                .slice(0, HARNESS_SKELETON_ROWS)
                .map((label) => (
                  <BreakdownChartSkeleton
                    key={label}
                    title={label}
                    series={AGENT_FAILURES_SERIES}
                  />
                ))
            : rows
                .filter((row) => row.reliability !== undefined)
                .map((row) => (
                  <BreakdownChart
                    key={row.runtime ?? NO_RUNTIME_LABEL}
                    title={runtimeLabel(row.runtime)}
                    series={AGENT_FAILURES_SERIES}
                    rows={agentFailureRows(row.reliability?.failures ?? [])}
                    empty="No run failed in this window."
                  />
                ))}
        </div>
      </AdminSection>
    </>
  );
}

export function AgentsScreen({
  hideAdmins,
  onHideAdminsChange,
  windowDays,
  onWindowDaysChange,
  account,
  onSignOut,
  frame,
}: AdminScreenShell & AdminRosterChoice & AdminWindowChoice): React.JSX.Element {
  const { reads, gate } = useAdminDoors();
  const shownWindow = reliabilityWindow(windowDays);
  const query = windowedReadQuery(hideAdmins, shownWindow);
  const read = useQuery({ ...adminAgentsQuery(reads, query), enabled: !gate.heldAtGate?.() });
  const withdraw = useAdminSignOut(onSignOut);
  const signOut = () => withdraw.mutate();

  const controls = (
    <AdminViewOptions
      windowDays={shownWindow}
      onWindowDaysChange={onWindowDaysChange}
      windows={ADMIN_RELIABILITY_WINDOWS}
      hideAdmins={hideAdmins}
      onHideAdminsChange={onHideAdminsChange}
    />
  );

  return adminReadView({
    read,
    gate,
    email: account?.email,
    onSignOut: signOut,
    failure: AGENTS_ERROR,
    loading: () =>
      frame(
        <PageSkeleton title="Agents" note={windowWords(shownWindow)} controls={controls}>
          <AgentsSections read={undefined} />
        </PageSkeleton>,
      ),
    failed: (error) =>
      frame(
        <AdminPage title="Agents" note={windowWords(shownWindow)} controls={controls}>
          {error}
        </AdminPage>,
      ),
    ready: (data, refreshed) =>
      frame(
        <AdminPage title="Agents" note={windowWords(shownWindow)} controls={controls}>
          {refreshed(<AgentsSections read={data} />)}
        </AdminPage>,
      ),
  });
}
