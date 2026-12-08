import type { BillingActivityAnswer } from "@repo/features/billing-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SETTINGS_SECTION_FRAME, SettingsSection } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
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
    "Coding agents started each day over the trailing year, whatever days are picked. Deleted agents aren't counted.",
  WORKSPACE_WHOSE: "The workspace's",
  OWN_WHOSE: "Your",
  READ_FAILED: "Activity could not be read.",
} as const;

function AgentsCalendar({
  answer,
  whose,
}: {
  answer: BillingActivityAnswer;
  whose: string;
}): React.JSX.Element {
  return (
    <ReplayMask>
      <ActivityCalendar
        daily={answer.calendar.map((each) => ({ day: each.day, count: each.agentsStarted }))}
        whose={whose}
        measure={CALENDAR_MEASURE.AGENTS_STARTED}
        generatedAt={answer.generatedAt}
      />
    </ReplayMask>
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
      <AgentsCalendar answer={answer} whose={manages ? WORDS.WORKSPACE_WHOSE : WORDS.OWN_WHOSE} />
    </SettingsSection>
  );
}

function ActivitySkeleton(): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}
      caption={WORDS.CALENDAR_CAPTION}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <ActivityCalendarSkeleton measure={CALENDAR_MEASURE.AGENTS_STARTED} />
    </SettingsSection>
  );
}

export function MemberActivity({
  workspaceId,
  manages,
  userId,
  whose,
}: {
  workspaceId: string;
  manages: boolean;
  userId: string;
  whose: string;
}): React.JSX.Element {
  const activity = useQuery(billingActivityQuery(workspaceId, undefined, manages, userId));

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
    return <ActivityCalendarSkeleton measure={CALENDAR_MEASURE.AGENTS_STARTED} />;
  }

  return <AgentsCalendar answer={activity.data} whose={whose} />;
}

export function UsageActivitySection({
  workspaceId,
  manages,
}: {
  workspaceId: string;
  manages: boolean;
}): React.JSX.Element {
  const activity = useQuery(billingActivityQuery(workspaceId, undefined, manages));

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
