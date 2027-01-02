import {
  CREDENTIAL_WORDS,
  type PlanProvider,
  planLineWords,
  planStanding,
} from "@repo/features/agent-credentials-model";
import { type PlanUsageRow, planUsageMeters } from "@repo/features/plan-usage-model";
import { type SubscriptionKeySummary, stopsAtUsage } from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  type UsageDisplay,
  type UsageDisplayMode,
  usageDisplay,
  usageSidebarLines,
} from "@repo/features/usage-display";
import { loadingWords } from "@repo/features/words";
import type { AppSending } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  SETTINGS_ORDER_HANDLE,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_ROW_REACH,
  SettingsLine,
  SettingsOrderedRows,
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
import { useRef } from "react";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import { UsageStrip } from "../desktop/usage-strip.js";
import { refusalShown } from "../failure-report.js";
import { HarnessMark } from "../harness-mark.js";
import { usePlanUsageReread } from "../tasks/agent-payer.js";
import { SettingsRowUsage, SettingsRowUsageSkeleton } from "../usage-meters.js";
import {
  RefreshUsage,
  USAGE_MODE_OPTIONS,
  USAGE_WORDS,
  type UsageProvider,
  usageProviders,
  useFirstUsageRead,
  useUsageProviderDrag,
} from "../usage-plans.js";
import { useUsagePreferences } from "../usage-preferences.js";
import { ChoiceRow } from "./choice-row.js";
import { CredentialMenu } from "./credential-menu.js";
import { KeysWorkspaceProvider, useKeysWorkspace } from "./keys-workspace.js";
import { ReadFailed } from "./marks.js";
import { useStopAt } from "./plan-stop-at.js";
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
  plan,
  name,
  alignWith,
}: {
  provider: PlanProvider;
  plan: AppSending<SubscriptionKeySummary>;
  name: string;
  alignWith: readonly PlanUsageRow[];
}): React.JSX.Element {
  const now = useMinute();
  const stop = useStopAt(plan);
  const door = useRef<HTMLButtonElement | null>(null);
  const first = useFirstUsageRead(plan, useKeysWorkspace());
  const words = planLineWords(provider, stop.shown, now);
  const meters = planStanding(plan) ? planUsageMeters(stop.shown, now) : undefined;
  const takesStopAt = stopsAtUsage(plan.kind);

  return (
    <>
      <SettingsRow
        leading={
          <SettingsRowMark>
            <HarnessMark provider={provider} />
          </SettingsRowMark>
        }
        label={<ReplayPrivate>{name}</ReplayPrivate>}
        description={
          <>
            {words === undefined ? null : <SettingsRowStateLine>{words}</SettingsRowStateLine>}
            {meters !== undefined ? (
              <SettingsRowUsage rows={meters.rows} heard={meters.updated} alignWith={alignWith} />
            ) : first.reading ? (
              <SettingsRowUsageSkeleton alignWith={alignWith} />
            ) : words !== undefined ? null : first.failed ? (
              CREDENTIAL_WORDS.REFRESH_USAGE_FAILED
            ) : (
              USAGE_WORDS.NO_USAGE
            )}
          </>
        }
        controls={SETTINGS_ROW_CONTROLS.BESIDE}
        reach={takesStopAt ? SETTINGS_ROW_REACH.MENU : SETTINGS_ROW_REACH.NONE}
        end={
          takesStopAt && plan.sending !== true
            ? () => <CredentialMenu thing={name} door={door} groups={[[stop.entry]]} />
            : undefined
        }
      />
      {takesStopAt ? stop.dialog : null}
    </>
  );
}

function ProviderRows({
  providers,
  display,
}: {
  providers: readonly UsageProvider[];
  display: UsageDisplay;
}): React.JSX.Element {
  const drag = useUsageProviderDrag(providers, display, SETTINGS_ORDER_HANDLE);
  const alignWith = providers.flatMap(({ plans }) => plans.flatMap(({ rows }) => rows));

  return (
    <SettingsOrderedRows
      label={SETTINGS_SECTIONS[SECTION.PLAN_LIMITS].head}
      onPointerDown={drag}
      rows={providers.map(({ provider, plans }) => ({
        key: provider,
        row: plans.map(({ plan, name }) => (
          <PlanLimitsRow
            key={plan.id}
            provider={provider}
            plan={plan}
            name={name}
            alignWith={alignWith}
          />
        )),
      }))}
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

function SidebarPreviewRow({ display }: { display: UsageDisplay }): React.JSX.Element {
  const lines = usageSidebarLines(display);

  return (
    <SettingsRow
      label={USAGE_WORDS.SIDEBAR_PREVIEW}
      description={
        lines.length > 0
          ? undefined
          : display.inSidebar
            ? USAGE_WORDS.PREVIEW_UNPINNED
            : USAGE_WORDS.PREVIEW_HIDDEN
      }
    >
      {lines.length === 0
        ? undefined
        : () => (
            <div
              className="w-(--sidebar-width) max-w-full rounded-control bg-sidebar px-ui-12 pt-ui-4 outline -outline-offset-1 outline-border"
              data-sidebar-preview=""
              inert
            >
              <UsageStrip usage={{ mode: display.mode, lines }} />
            </div>
          )}
    </SettingsRow>
  );
}

export function PlanLimitsSection(): React.JSX.Element {
  const workspaceId = usePreferencesWorkspace();
  const { held, retry } = useProviderKeys(workspaceId);
  const stored = useUsagePreferences();
  const now = useMinute();
  const answer = heldValue(held);
  const display = usageDisplay(answer ?? { subscriptions: [] }, stored, now);
  const providers = answer === undefined ? [] : usageProviders(answer, display, now);
  usePlanUsageReread(true);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.PLAN_LIMITS)}
      caption={providers.length > 1 ? USAGE_WORDS.ORDER_CAPTION : undefined}
      action={<RefreshUsage plans={answer?.subscriptions ?? []} />}
    >
      {providers.length > 0 && workspaceId !== undefined ? (
        <KeysWorkspaceProvider value={workspaceId}>
          <ProviderRows providers={providers} display={display} />
        </KeysWorkspaceProvider>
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
      {answer === undefined ? null : <SidebarPreviewRow display={display} />}
    </SettingsSection>
  );
}
