import {
  CREDENTIAL_WORDS,
  HARNESS_PLAN,
  keepsPlan,
  type PlanProvider,
  planProblemWords,
  planStanding,
  plansOf,
  usageNeverRead,
} from "@repo/features/agent-credentials-model";
import { type PlanUsageRow, planUsageMeters } from "@repo/features/plan-usage-model";
import {
  type ProviderKeysAnswer,
  planNamesOf,
  readsPlanUsage,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { readFailed } from "@repo/features/read-failed";
import {
  USAGE_DISPLAY_MODE_LABEL,
  USAGE_DISPLAY_MODE_LIST,
  type UsageDisplay,
  usageProviderMoved,
} from "@repo/features/usage-display";
import { ACT_KIND } from "@repo/host/acts";
import type { AppSending } from "@repo/host/app-state";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { IconButton, Tooltip } from "@repo/ui";
import { RefreshCwIcon } from "@repo/ui/icons";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { type PointerEventHandler, useEffect } from "react";
import { usePreferencesWorkspace } from "./account-choices.js";
import { actMutation, pressMutation } from "./act-mutations.js";
import { useRowDrag } from "./desktop/use-row-drag.js";
import { usageRefreshAnswered, usageRefreshFailed } from "./settings/usage-refresh-outcome.js";
import { useWorkingToast } from "./toast.js";

export const USAGE_WORDS = {
  TITLE: "Usage",
  OPTIONS: "Usage options",
  SHOW_IN_SIDEBAR: "Show in sidebar",
  DISPLAY_MODE: "Plan usage",
  SIDEBAR_PREVIEW: "Sidebar preview",
  PREVIEW_HIDDEN: "Hidden",
  PREVIEW_UNPINNED: "Nothing pinned",
  ORDER_CAPTION:
    "Drag to set the display order here and in the sidebar. Billing order is set in Settings › Agents.",
  NO_PLANS: "No plans connected",
  NO_USAGE: "No usage reported",
  PIN: "Pin to sidebar",
  UNPIN: "Unpin from sidebar",
} as const;

export const USAGE_MODE_OPTIONS = USAGE_DISPLAY_MODE_LIST.map((value) => ({
  value,
  label: USAGE_DISPLAY_MODE_LABEL[value],
}));

export interface UsagePlan {
  readonly plan: SubscriptionKeySummary;
  readonly name: string;
  readonly problem: string | undefined;
  readonly rows: readonly PlanUsageRow[];
  readonly heard: string | undefined;
}

export interface UsageProvider {
  readonly provider: PlanProvider;
  readonly plans: readonly UsagePlan[];
}

export function usageProviders(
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
            name: names.get(plan.id) ?? HARNESS_PLAN[provider].planName,
            problem: planProblemWords(provider, plan, now),
            rows: meters?.rows ?? [],
            heard: meters?.heard,
          };
        }),
      },
    ];
  });
}

export function useUsageProviderDrag(
  providers: readonly UsageProvider[],
  display: UsageDisplay,
  handle: string,
): PointerEventHandler<HTMLElement> | undefined {
  const { mutateAsync } = useMutation(pressMutation(ACT_KIND.SETTING_UPDATE));

  return useRowDrag(
    (from, to) => {
      const shown = providers.map(({ provider }) => provider);
      const value = usageProviderMoved(display, shown, from, to);

      if (value === undefined) return undefined;

      return mutateAsync({ field: APP_SETTING_SCHEMA.usageProviderOrder.field, value }).then(
        () => undefined,
        () => undefined,
      );
    },
    { handle },
  );
}

interface FirstUsageRead {
  readonly reading: boolean;
  readonly failed: boolean;
}

export function useFirstUsageRead(
  plan: AppSending<SubscriptionKeySummary>,
  workspaceId: string | undefined,
): FirstUsageRead {
  const read = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE));
  const { mutate, isIdle, isPending } = read;

  const sending = plan.sending === true;
  const unread = readsPlanUsage(plan.kind) && usageNeverRead(plan);
  const reads = unread && !sending;

  useEffect(() => {
    if (reads && workspaceId !== undefined) mutate({ subscriptionId: plan.id, workspaceId });
  }, [reads, mutate, plan.id, plan.addedAt, workspaceId]);

  return {
    reading: unread && (sending || isIdle || isPending),
    failed: unread && readFailed(read),
  };
}

export function RefreshUsage({
  plans,
}: {
  plans: readonly SubscriptionKeySummary[];
}): React.JSX.Element {
  const workspaceId = usePreferencesWorkspace();
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE));

  const refreshing = useIsMutating({ mutationKey: [ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE] }) > 0;

  const working = useWorkingToast();
  const read = plans.filter((plan) => readsPlanUsage(plan.kind));
  const standing = read.filter(planStanding);

  const refresh = async (within: string) => {
    const settle = working(CREDENTIAL_WORDS.REFRESHING_USAGE);

    const notices = await Promise.all(
      read.map(async (plan) => ({
        plan,
        notice: await mutateAsync({ subscriptionId: plan.id, workspaceId: within }).then(
          (answer) => usageRefreshAnswered(answer, plan),
          usageRefreshFailed,
        ),
      })),
    );

    const heard =
      standing.length === 0 ? notices : notices.filter(({ plan }) => standing.includes(plan));

    const told = heard.find(({ notice }) => notice.failure !== undefined) ?? heard[0];

    if (told !== undefined) settle(told.notice);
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
