import type { BillingActivityAnswer } from "@repo/features/billing-wire";
import { formatCount } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatMonth } from "@repo/features/time-format";
import { countWords, readingWords, TERM } from "@repo/features/words";
import {
  SETTINGS_SECTION_FRAME,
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
import {
  ActivityCalendar,
  ActivityCalendarSkeleton,
  CALENDAR_MEASURE,
} from "../admin/charts/activity-calendar.js";
import { billingActivityQuery } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const WORDS = {
  CALENDAR_CAPTION:
    "Coding agents started each day over the trailing year, whatever month is picked. Deleted agents aren't counted.",
  WORKSPACE_WHOSE: "The workspace's",
  OWN_WHOSE: "Your",
  membersCaption: (month: string) => `Each member's agents' work in ${month}.`,
  repositoriesCaption: (month: string) => `Work in ${month} by repository.`,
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

function CalendarSection({
  answer,
  manages,
}: {
  answer: BillingActivityAnswer;
  manages: boolean;
}): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}
      caption={WORDS.CALENDAR_CAPTION}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <ReplayMask>
        <ActivityCalendar
          daily={answer.calendar.map((each) => ({ day: each.day, count: each.agentsStarted }))}
          whose={manages ? WORDS.WORKSPACE_WHOSE : WORDS.OWN_WHOSE}
          measure={CALENDAR_MEASURE.AGENTS_STARTED}
          generatedAt={answer.generatedAt}
        />
      </ReplayMask>
    </SettingsSection>
  );
}

function ActivitySkeleton(): React.JSX.Element {
  return (
    <>
      <SettingsSection
        {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}
        caption={WORDS.CALENDAR_CAPTION}
        frame={SETTINGS_SECTION_FRAME.NONE}
      >
        <ActivityCalendarSkeleton measure={CALENDAR_MEASURE.AGENTS_STARTED} />
      </SettingsSection>
      <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />
    </>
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
      {...settingsSectionHead(SECTION.USAGE_ACTIVITY_MEMBERS)}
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
      {...settingsSectionHead(SECTION.USAGE_ACTIVITY_REPOSITORIES)}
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
      <SettingsSection {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={activity.error}
          onRetry={() => void activity.refetch()}
        />
      </SettingsSection>
    );
  }

  if (activity.data === undefined) return <ActivitySkeleton />;

  return (
    <>
      <CalendarSection answer={activity.data} manages={manages} />
      {nameOf === undefined ? null : <MembersSection answer={activity.data} nameOf={nameOf} />}
      <RepositoriesSection answer={activity.data} />
    </>
  );
}
