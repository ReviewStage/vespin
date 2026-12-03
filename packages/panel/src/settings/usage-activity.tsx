/**
 * usage-activity.tsx -- Settings › Billing's Activity: the coding agents started and the pull requests they merged in the picked month.
 *
 * All of it is the month Usage by day picked (`billing.activity`): an agent
 * counts in the month it was started in and a pull request in the month
 * GitHub says it merged in, both exact. Activity says the month's totals;
 * Activity by member, to an owner or admin, and Activity by repository say
 * each one's share, a pull request linked to agents of two members counting
 * under each of them and once in the totals. Only what is still on record
 * counts, which the caption says: an agent deleted with its task takes its
 * pull requests with it. Any other member reads their own work alone.
 * Names and counts are a member's own, so session replay masks them.
 */

import type { BillingActivityAnswer } from "@repo/features/billing-wire";
import { formatCount } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatMonth } from "@repo/features/time-format";
import { readingWords } from "@repo/features/words";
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

/** The words the sections say. */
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

/** A row while the month's work is read: its words and its counts. */
const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

/** One row's counts of work. */
interface ActivityCounts {
  readonly agentsStarted: number;
  readonly pullRequestsMerged: number;
}

/** A row's counts as words: its agents started and pull requests merged. */
function countsWords(counts: ActivityCounts): string {
  const agents = `${formatCount(counts.agentsStarted)} ${counts.agentsStarted === 1 ? "agent" : "agents"}`;

  return `${agents} · ${formatCount(counts.pullRequestsMerged)} merged`;
}

/** The rows, the most pull requests merged first, then the most agents started. */
function busiestFirst<Row extends ActivityCounts>(rows: readonly Row[]): readonly Row[] {
  return rows.toSorted(
    (a, b) => b.pullRequestsMerged - a.pullRequestsMerged || b.agentsStarted - a.agentsStarted,
  );
}

/** A row of a breakdown of work: its name, and its counts, both masked as a member's own. */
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

/** A section's line where the month has no work in it. */
function NoActivityRow(): React.JSX.Element {
  return (
    <SettingsRow label={WORDS.NONE}>
      {() => <SettingsRowValue>{formatCount(0)}</SettingsRowValue>}
    </SettingsRow>
  );
}

/** Activity: the month's coding agents started and pull requests merged, in all. */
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

/** Activity by member, for an owner or admin: each member's month, the busiest first. */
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

/** Activity by repository: each repository's month, the busiest first, and agents started on none last. */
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

/**
 * Activity, Activity by member to an owner or admin, and Activity by
 * repository over the month Usage by day is drawing. `nameOf` names a
 * member to an owner or admin; a member's work is all their own, so it is
 * left out.
 */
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
