import type { BillingActivityAnswer } from "@repo/features/billing-wire";
import { formatCount } from "@repo/features/number-format";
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
import { billingActivityQuery } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const WORDS = {
  caption: (month: string) =>
    `Coding agents started, and pull requests agents merged, in ${month}. Deleted agents and their pull requests aren't counted.`,
  membersCaption: (month: string) => `Each member's agents' work in ${month}.`,
  repositoriesCaption: (month: string) => `Work in ${month} by repository.`,
  AGENTS_STARTED: "Coding agents started",
  PULL_REQUESTS_MERGED: "Pull requests merged",
  NO_REPOSITORY: "No repository",
  NONE: "No activity",
  READING: "activity",
  READ_FAILED: "Activity could not be read.",
} as const;

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

interface ActivityCounts {
  readonly agentsStarted: number;
  readonly pullRequestsMerged: number;
}

function countsWords(counts: ActivityCounts): string {
  const agents = countWords(counts.agentsStarted, TERM.AGENT, { grouped: true });

  return `${agents} · ${formatCount(counts.pullRequestsMerged)} merged`;
}

function busiestFirst<Row extends ActivityCounts>(rows: readonly Row[]): readonly Row[] {
  return rows.toSorted(
    (a, b) => b.pullRequestsMerged - a.pullRequestsMerged || b.agentsStarted - a.agentsStarted,
  );
}

function ActivityRow({
  label,
  counts,
}: {
  label: string;
  counts: ActivityCounts;
}): React.JSX.Element {
  return (
    <SettingsRow label={<ReplayMask>{label}</ReplayMask>}>
      {() => (
        <SettingsRowValue>
          <ReplayMask>{countsWords(counts)}</ReplayMask>
        </SettingsRowValue>
      )}
    </SettingsRow>
  );
}

function NoActivityRow(): React.JSX.Element {
  return (
    <SettingsRow label={WORDS.NONE}>
      {() => <SettingsRowValue>{formatCount(0)}</SettingsRowValue>}
    </SettingsRow>
  );
}

function TotalsSection({ answer }: { answer: BillingActivityAnswer }): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_ACTIVITY)}
      caption={WORDS.caption(formatMonth(answer.month))}
    >
      <SettingsRow label={WORDS.AGENTS_STARTED}>
        {() => (
          <SettingsRowValue>
            <ReplayMask>{formatCount(answer.agentsStarted)}</ReplayMask>
          </SettingsRowValue>
        )}
      </SettingsRow>
      <SettingsRow label={WORDS.PULL_REQUESTS_MERGED}>
        {() => (
          <SettingsRowValue>
            <ReplayMask>{formatCount(answer.pullRequestsMerged)}</ReplayMask>
          </SettingsRowValue>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}

function MembersSection({
  answer,
  nameOf,
}: {
  answer: BillingActivityAnswer;
  nameOf: (userId: string) => string;
}): React.JSX.Element {
  const rows = busiestFirst(answer.members);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_ACTIVITY_MEMBERS)}
      caption={WORDS.membersCaption(formatMonth(answer.month))}
    >
      {rows.length === 0 ? (
        <NoActivityRow />
      ) : (
        rows.map((row) => (
          <Fragment key={row.userId}>
            <ActivityRow label={nameOf(row.userId)} counts={row} />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

function RepositoriesSection({ answer }: { answer: BillingActivityAnswer }): React.JSX.Element {
  const rows = busiestFirst(answer.repositories).toSorted(
    (a, b) => Number(a.repository === null) - Number(b.repository === null),
  );

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_ACTIVITY_REPOSITORIES)}
      caption={WORDS.repositoriesCaption(formatMonth(answer.month))}
    >
      {rows.length === 0 ? (
        <NoActivityRow />
      ) : (
        rows.map((row) => (
          <Fragment key={row.repository ?? "none"}>
            <ActivityRow label={row.repository ?? WORDS.NO_REPOSITORY} counts={row} />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

export function UsageActivitySections({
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
  const activity = useQuery(billingActivityQuery(workspaceId, month, manages));

  if (activity.data === undefined && activity.isError) {
    return (
      <SettingsSection {...settingsSectionHead(SECTION.BILLING_ACTIVITY)}>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={activity.error}
          onRetry={() => void activity.refetch()}
        />
      </SettingsSection>
    );
  }

  if (activity.data === undefined) {
    return (
      <SettingsRowsSkeleton
        label={readingWords(WORDS.READING)}
        rows={[ROW_SKELETON, ROW_SKELETON]}
      />
    );
  }

  return (
    <>
      <TotalsSection answer={activity.data} />
      {nameOf === undefined ? null : <MembersSection answer={activity.data} nameOf={nameOf} />}
      <RepositoriesSection answer={activity.data} />
    </>
  );
}
