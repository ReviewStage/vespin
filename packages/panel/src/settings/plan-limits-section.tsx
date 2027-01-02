import { CREDENTIAL_WORDS, type PlanProvider } from "@repo/features/agent-credentials-model";
import type { PlanUsageRow } from "@repo/features/plan-usage-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type UsageDisplayMode, usageDisplay } from "@repo/features/usage-display";
import { loadingWords } from "@repo/features/words";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import {
  SETTINGS_ROW_MARK_WIDTH,
  SettingsLine,
  SettingsRow,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsSection,
  useMinute,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { APP_SETTING_ID } from "@repo/wire/app-settings";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import { refusalShown } from "../failure-report.js";
import { HarnessMark } from "../harness-mark.js";
import { usePlanUsageReread } from "../tasks/agent-payer.js";
import { SettingsRowUsage, SettingsRowUsageSkeleton } from "../usage-meters.js";
import {
  RefreshUsage,
  USAGE_MODE_OPTIONS,
  USAGE_WORDS,
  type UsagePlan,
  usageProviders,
  useFirstUsageRead,
} from "../usage-plans.js";
import { useUsagePreferences } from "../usage-preferences.js";
import { ChoiceRow } from "./choice-row.js";
import { ReadFailed } from "./marks.js";
import { useSettingRowWrite } from "./row-write.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

const PLAN_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [],
};

function PlanLimitsRow({
  provider,
  shown,
  alignWith,
}: {
  provider: PlanProvider;
  shown: UsagePlan;
  alignWith: readonly PlanUsageRow[];
}): React.JSX.Element {
  const { plan, name, problem, rows, updated } = shown;
  const reading = useFirstUsageRead(plan, usePreferencesWorkspace());

  return (
    <SettingsRow
      leading={
        <SettingsRowMark>
          <HarnessMark provider={provider} />
        </SettingsRowMark>
      }
      label={<ReplayPrivate>{name}</ReplayPrivate>}
      description={
        <>
          {problem === undefined ? null : <SettingsRowStateLine>{problem}</SettingsRowStateLine>}
          {rows.length > 0 ? (
            <SettingsRowUsage rows={rows} heard={updated} alignWith={alignWith} />
          ) : reading ? (
            <SettingsRowUsageSkeleton alignWith={alignWith} />
          ) : problem === undefined ? (
            USAGE_WORDS.NO_USAGE
          ) : null}
        </>
      }
    />
  );
}

function DisplayRows({
  inSidebar,
  mode,
}: {
  inSidebar: boolean;
  mode: UsageDisplayMode;
}): React.JSX.Element {
  const sidebarWrite = useSettingRowWrite(
    APP_SETTING_SCHEMA.usageInSidebar.field,
    (on: boolean) => on,
    (value) => value === true,
  );

  const modeWrite = useSettingRowWrite(
    APP_SETTING_SCHEMA.usageDisplayMode.field,
    (next: UsageDisplayMode) => next,
    (value) => value ?? mode,
  );

  return (
    <>
      <SwitchRow
        label={USAGE_WORDS.SHOW_IN_SIDEBAR}
        anchor={APP_SETTING_ID.USAGE_IN_SIDEBAR}
        checked={inSidebar}
        write={sidebarWrite}
      />
      <ChoiceRow
        label={USAGE_WORDS.DISPLAY_MODE}
        anchor={APP_SETTING_ID.USAGE_DISPLAY_MODE}
        saves={modeWrite.savedAt}
        error={refusalShown(modeWrite.refusal, FAILURE_SURFACE.SETTING_WRITE)}
        items={USAGE_MODE_OPTIONS}
        value={mode}
        onChange={modeWrite.run}
      />
    </>
  );
}

export function PlanLimitsSection(): React.JSX.Element {
  const { held, retry } = useProviderKeys(usePreferencesWorkspace());
  const stored = useUsagePreferences();
  const now = useMinute();
  const answer = heldValue(held);
  const display = usageDisplay(answer ?? { subscriptions: [] }, stored, now);
  const providers = answer === undefined ? [] : usageProviders(answer, display, now);
  const alignWith = providers.flatMap(({ plans }) => plans.flatMap(({ rows }) => rows));
  usePlanUsageReread(true);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.PLAN_LIMITS)}
      action={<RefreshUsage plans={answer?.subscriptions ?? []} />}
    >
      {providers.length > 0 ? (
        providers.flatMap(({ provider, plans }) =>
          plans.map((shown) => (
            <PlanLimitsRow
              key={shown.plan.id}
              provider={provider}
              shown={shown}
              alignWith={alignWith}
            />
          )),
        )
      ) : answer !== undefined ? (
        <SettingsLine>{USAGE_WORDS.NO_PLANS}</SettingsLine>
      ) : held.standing === HELD_STANDING.NEVER_FAILED ? (
        <ReadFailed
          line={CREDENTIAL_WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.AGENT_KEYS_READ}
          error={held}
          onRetry={() => void retry()}
        />
      ) : (
        <SettingsRowsSkeleton label={loadingWords("plan usage")} rows={[PLAN_ROW_SKELETON]} />
      )}
      <DisplayRows inSidebar={display.inSidebar} mode={display.mode} />
    </SettingsSection>
  );
}
