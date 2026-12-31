import type { BillingActivityAnswer } from "@repo/features/billing-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SETTINGS_SECTION_FRAME, SettingsSection } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import {
  ActivityCalendar,
  ActivityCalendarSkeleton,
  CALENDAR_MEASURE,
} from "../admin/charts/activity-calendar.js";
import { billingActivityQuery } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { usageDay } from "./usage-range.js";

const WORDS = {
  WORKSPACE_WHOSE: "The workspace's",
  OWN_WHOSE: "Your",
  nameWhose: (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`),
  READ_FAILED: "Couldn't load activity.",
} as const;

function AgentsCalendar({
  answer,
  whose,
}: {
  answer: BillingActivityAnswer;
  whose: string;
}): React.JSX.Element {
  return (
    <ReplayPrivate>
      <ActivityCalendar
        daily={answer.calendar.map((each) => ({ day: each.day, count: each.agentsStarted }))}
        whose={whose}
        measure={CALENDAR_MEASURE.AGENTS_STARTED}
        generatedAt={answer.generatedAt}
        today={usageDay(answer.generatedAt)}
        plain
      />
    </ReplayPrivate>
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
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <AgentsCalendar answer={answer} whose={manages ? WORDS.WORKSPACE_WHOSE : WORDS.OWN_WHOSE} />
    </SettingsSection>
  );
}

function ActivitySkeleton(): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <ActivityCalendarSkeleton measure={CALENDAR_MEASURE.AGENTS_STARTED} plain />
    </SettingsSection>
  );
}

export function FilteredActivity({
  workspaceId,
  manages,
  userId,
  managerAgentId,
  whose,
}: {
  workspaceId: string;
  manages: boolean;
  userId?: string | undefined;
  managerAgentId?: string | undefined;
  whose: string;
}): React.JSX.Element {
  const activity = useQuery(
    billingActivityQuery(workspaceId, undefined, manages, userId, managerAgentId),
  );

  if (activity.data === undefined && activity.isError) {
    return (
      <ReadFailed
        line={WORDS.READ_FAILED}
        surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
        error={activity.error}
        onRetry={() => void activity.refetch()}
      />
    );
  }

  if (activity.data === undefined) {
    return <ActivityCalendarSkeleton measure={CALENDAR_MEASURE.AGENTS_STARTED} plain />;
  }

  return <AgentsCalendar answer={activity.data} whose={whose} />;
}

function filteredWhose(memberName: string | undefined, managerName: string | undefined): string {
  const name = memberName ?? managerName;

  return name === undefined ? WORDS.WORKSPACE_WHOSE : WORDS.nameWhose(name);
}

export function UsageActivitySection({
  workspaceId,
  manages,
  member,
  memberName,
  manager,
  managerName,
}: {
  workspaceId: string;
  manages: boolean;
  member?: string | undefined;
  memberName?: string | undefined;
  manager?: string | undefined;
  managerName?: string | undefined;
}): React.JSX.Element {
  const filtered = member !== undefined || manager !== undefined;

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, undefined, manages),
    enabled: !filtered,
  });

  if (filtered) {
    return (
      <SettingsSection
        {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}
        frame={SETTINGS_SECTION_FRAME.NONE}
      >
        <FilteredActivity
          workspaceId={workspaceId}
          manages={manages}
          userId={member}
          managerAgentId={manager}
          whose={filteredWhose(memberName, managerName)}
        />
      </SettingsSection>
    );
  }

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

  return <CalendarSection answer={activity.data} manages={manages} />;
}
