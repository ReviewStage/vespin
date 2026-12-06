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
    "Coding agents started each day over the trailing year, whatever month is picked. Deleted agents aren't counted.",
  WORKSPACE_WHOSE: "The workspace's",
  OWN_WHOSE: "Your",
  READ_FAILED: "Activity could not be read.",
} as const;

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
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_ACTIVITY)}
      caption={WORDS.CALENDAR_CAPTION}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <ActivityCalendarSkeleton measure={CALENDAR_MEASURE.AGENTS_STARTED} />
    </SettingsSection>
  );
}

export function UsageActivitySection({
  workspaceId,
  month,
  manages,
}: {
  workspaceId: string;
  month: string | undefined;
  manages: boolean;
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

  return <CalendarSection answer={activity.data} manages={manages} />;
}
