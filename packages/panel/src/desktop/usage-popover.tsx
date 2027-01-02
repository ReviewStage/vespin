import {
  CREDENTIAL_WORDS,
  HARNESS_INFO,
  HARNESS_PLAN,
  keepsPlan,
  type PlanProvider,
  planProblemWords,
  planStanding,
  plansOf,
} from "@repo/features/agent-credentials-model";
import { type PlanUsageRow, planUsageMeters } from "@repo/features/plan-usage-model";
import {
  type ProviderKeysAnswer,
  planNamesOf,
  readsPlanUsage,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  USAGE_DISPLAY_MODE_LABEL,
  USAGE_DISPLAY_MODE_LIST,
  type UsageDisplay,
  usageDisplay,
  usagePinToggled,
  usageProviderMoved,
} from "@repo/features/usage-display";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import {
  BUTTON_SIZE,
  GearIcon,
  IconButton,
  NOTE_LINE_LOOK,
  NoteLine,
  OneLine,
  OrderedSections,
  PopoverCard,
  PopoverIconButton,
  SECTION_ORDER_HANDLE,
  SETTINGS_ROW_CONTROLS,
  SettingsSection,
  Skeleton,
  SkeletonRegion,
  Tooltip,
  useMinute,
} from "@repo/ui";
import { PinIcon, RefreshCwIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { type RefObject, useState } from "react";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import { actMutation, pressMutation } from "../act-mutations.js";
import { HarnessMark } from "../harness-mark.js";
import { ChoiceRow } from "../settings/choice-row.js";
import { ReadFailed } from "../settings/marks.js";
import { SwitchRow } from "../settings/switch-row.js";
import { usageRefreshAnswered, usageRefreshFailed } from "../settings/usage-refresh-outcome.js";
import { usePlanUsageReread } from "../tasks/agent-payer.js";
import { useWorkingToast } from "../toast.js";
import { USAGE_METERS_WIDTH, UsageMeters } from "../usage-meters.js";
import { useUsagePreferences } from "../usage-preferences.js";
import { useRowDrag } from "./use-row-drag.js";

export const USAGE_WORDS = {
  TITLE: "Usage",
  OPTIONS: "Usage options",
  SHOW_IN_SIDEBAR: "Show in sidebar",
  DISPLAY_MODE: "Plan usage",
  NO_PLANS: "No plans connected",
  NO_USAGE: "No usage reported",
  PIN: "Pin to sidebar",
  UNPIN: "Unpin from sidebar",
} as const;

const MODE_OPTIONS = USAGE_DISPLAY_MODE_LIST.map((value) => ({
  value,
  label: USAGE_DISPLAY_MODE_LABEL[value],
}));

interface UsagePlan {
  readonly plan: SubscriptionKeySummary;
  readonly name: string | undefined;
  readonly problem: string | undefined;
  readonly rows: readonly PlanUsageRow[];
  readonly heard: string | undefined;
}

interface UsageProvider {
  readonly provider: PlanProvider;
  readonly plans: readonly UsagePlan[];
}

function usageProviders(
  answer: ProviderKeysAnswer,
  display: UsageDisplay,
  now: number,
): readonly UsageProvider[] {
  return display.providers.filter(keepsPlan).flatMap((provider) => {
    const plans = plansOf(answer, provider);
    const names = planNamesOf(provider, plans);

    if (plans.length === 0) return [];

    return [
      {
        provider,
        plans: plans.map((plan) => {
          const meters = planStanding(plan) ? planUsageMeters(plan, now) : undefined;

          return {
            plan,
            name:
              plans.length > 1
                ? (names.get(plan.id) ?? HARNESS_PLAN[provider].planName)
                : undefined,
            problem: planProblemWords(provider, plan, now),
            rows: meters?.rows ?? [],
            heard: meters?.heard,
          };
        }),
      },
    ];
  });
}

function RefreshUsage({ plans }: { plans: readonly SubscriptionKeySummary[] }): React.JSX.Element {
  const workspaceId = usePreferencesWorkspace();
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE));

  const refreshing = useIsMutating({ mutationKey: [ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE] }) > 0;

  const working = useWorkingToast();
  const read = plans.filter((plan) => planStanding(plan) && readsPlanUsage(plan.kind));

  const refresh = async (within: string) => {
    const settle = working(CREDENTIAL_WORDS.REFRESHING_USAGE);

    const notices = await Promise.all(
      read.map((plan) =>
        mutateAsync({ subscriptionId: plan.id, workspaceId: within }).then(
          (answer) => usageRefreshAnswered(answer, plan),
          usageRefreshFailed,
        ),
      ),
    );

    const told = notices.find((notice) => notice.failure !== undefined) ?? notices[0];

    if (told !== undefined) settle(told);
  };

  return (
    <Tooltip label={CREDENTIAL_WORDS.REFRESH_USAGE}>
      <IconButton
        icon={<RefreshCwIcon />}
        label={CREDENTIAL_WORDS.REFRESH_USAGE}
        busy={refreshing}
        busyLabel={CREDENTIAL_WORDS.REFRESHING_USAGE}
        disabled={read.length === 0 || workspaceId === undefined}
        onClick={() => {
          if (workspaceId !== undefined) void refresh(workspaceId);
        }}
      />
    </Tooltip>
  );
}

function UsageOptions({ display }: { display: UsageDisplay }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { mutate: updateSetting } = useMutation(pressMutation(ACT_KIND.SETTING_UPDATE));

  return (
    <PopoverIconButton
      icon={<GearIcon />}
      label={USAGE_WORDS.OPTIONS}
      title={USAGE_WORDS.OPTIONS}
      hint={USAGE_WORDS.OPTIONS}
      open={open}
      onOpenChange={(next) => setOpen(next)}
    >
      <div className="w-popover-regular p-card-inset-snug">
        <SettingsSection>
          <SwitchRow
            label={USAGE_WORDS.SHOW_IN_SIDEBAR}
            checked={display.inSidebar}
            onChange={(value) =>
              updateSetting({ field: APP_SETTING_SCHEMA.usageInSidebar.field, value })
            }
          />
          <ChoiceRow
            label={USAGE_WORDS.DISPLAY_MODE}
            value={display.mode}
            items={MODE_OPTIONS}
            controls={SETTINGS_ROW_CONTROLS.BESIDE}
            onChange={(value) =>
              updateSetting({ field: APP_SETTING_SCHEMA.usageDisplayMode.field, value })
            }
          />
        </SettingsSection>
      </div>
    </PopoverIconButton>
  );
}

function PinButton({
  meter,
  pinned,
  onToggle,
}: {
  meter: string;
  pinned: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const words = pinned ? USAGE_WORDS.UNPIN : USAGE_WORDS.PIN;

  return (
    <Tooltip label={words}>
      <IconButton
        icon={
          <span className={pinned ? "flex [&>svg]:fill-current" : "flex"}>
            <PinIcon />
          </span>
        }
        label={`${words}: ${meter}`}
        size={BUTTON_SIZE.COMPACT}
        pressed={pinned}
        onClick={onToggle}
      />
    </Tooltip>
  );
}

function PlanMeters({
  provider,
  shown,
  display,
  alignWith,
  onPin,
}: {
  provider: PlanProvider;
  shown: UsagePlan;
  display: UsageDisplay;
  alignWith: readonly PlanUsageRow[];
  onPin: (id: string) => void;
}): React.JSX.Element {
  const { plan, name, problem, rows, heard } = shown;
  const windows = display.windows.filter((window) => window.planId === plan.id);

  return (
    <div className="flex flex-col gap-ui-4 pb-ui-8 last:pb-0 not-first:border-t not-first:border-border not-first:pt-ui-8">
      {name === undefined ? null : (
        <OneLine className="text-muted-foreground">
          <ReplayPrivate>{name}</ReplayPrivate>
        </OneLine>
      )}
      {problem === undefined ? null : <span className="text-muted-foreground">{problem}</span>}
      {rows.length > 0 ? (
        <UsageMeters
          rows={rows}
          heard={heard}
          width={USAGE_METERS_WIDTH.FILL}
          alignWith={alignWith}
          endOf={(at) => {
            const window = windows[at];

            return window === undefined ? null : (
              <PinButton
                meter={`${HARNESS_INFO[provider].name} ${window.row.label}`}
                pinned={window.pinned}
                onToggle={() => onPin(window.id)}
              />
            );
          }}
        />
      ) : problem === undefined ? (
        <span className="text-muted-foreground">{USAGE_WORDS.NO_USAGE}</span>
      ) : null}
    </div>
  );
}

function UsageProviders({
  providers,
  display,
}: {
  providers: readonly UsageProvider[];
  display: UsageDisplay;
}): React.JSX.Element {
  const stored = useUsagePreferences();
  const { mutate, mutateAsync } = useMutation(pressMutation(ACT_KIND.SETTING_UPDATE));

  const drag = useRowDrag(
    (from, to) => {
      const shown = providers.map(({ provider }) => provider);
      const value = usageProviderMoved(display, shown, from, to);

      if (value === undefined) return undefined;

      return mutateAsync({ field: APP_SETTING_SCHEMA.usageProviderOrder.field, value }).then(
        () => undefined,
        () => undefined,
      );
    },
    { handle: SECTION_ORDER_HANDLE },
  );

  const pin = (id: string) => {
    const value = usagePinToggled(display, stored, id);

    if (value !== undefined) mutate({ field: APP_SETTING_SCHEMA.pinnedUsageWindows.field, value });
  };

  const alignWith = providers.flatMap(({ plans }) => plans.flatMap(({ rows }) => rows));

  return (
    <OrderedSections
      label={USAGE_WORDS.TITLE}
      onPointerDown={drag}
      sections={providers.map(({ provider, plans }) => ({
        key: provider,
        mark: <HarnessMark provider={provider} />,
        title: HARNESS_INFO[provider].name,
        body: plans.map((plan) => (
          <PlanMeters
            key={plan.plan.id}
            provider={provider}
            shown={plan}
            display={display}
            alignWith={alignWith}
            onPin={pin}
          />
        )),
      }))}
    />
  );
}

function UsageSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={loadingWords("plan usage")}>
      <Skeleton width="20em" />
      <Skeleton width="12em" />
    </SkeletonRegion>
  );
}

export function UsagePopover({
  anchor,
  anchorToggles,
  open,
  onOpenChange,
}: {
  anchor: RefObject<HTMLElement | null>;
  anchorToggles?: boolean | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const { held, retry } = useProviderKeys(usePreferencesWorkspace());
  const stored = useUsagePreferences();
  const now = useMinute();
  const answer = heldValue(held);
  const display = usageDisplay(answer ?? { subscriptions: [] }, stored, now);
  const providers = answer === undefined ? [] : usageProviders(answer, display, now);
  usePlanUsageReread(open);

  return (
    <PopoverCard
      title={USAGE_WORDS.TITLE}
      anchor={anchor}
      anchorToggles={anchorToggles}
      open={open}
      onOpenChange={onOpenChange}
      actions={
        <>
          <RefreshUsage plans={answer?.subscriptions ?? []} />
          <UsageOptions display={display} />
        </>
      }
    >
      {providers.length > 0 ? (
        <UsageProviders providers={providers} display={display} />
      ) : answer !== undefined ? (
        <NoteLine look={NOTE_LINE_LOOK.LIST}>{USAGE_WORDS.NO_PLANS}</NoteLine>
      ) : held.standing === HELD_STANDING.NEVER_FAILED ? (
        <ReadFailed
          line={CREDENTIAL_WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.AGENT_KEYS_READ}
          error={held}
          onRetry={() => void retry()}
        />
      ) : (
        <UsageSkeleton />
      )}
    </PopoverCard>
  );
}
