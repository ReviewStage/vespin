import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { noticeHarnessOf, usageLimitAgentOf } from "@repo/features/agent-runtime-models";
import type { UsageHold } from "@repo/features/agent-status";
import { AGENT_PAYER, type AgentPayer, type AgentSummary } from "@repo/features/agent-wire";
import { HARNESS_SPEC, planPayerOfHarness } from "@repo/features/harness-spec";
import type { ModelProvider } from "@repo/features/models-wire";
import { planStopped, type SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { distanceText } from "@repo/features/time-format";
import {
  RESET_CREDIT_WORDS,
  USAGE_HOLD_WORDS,
  usageHoldWords,
} from "@repo/features/usage-limit-words";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  STATUS_TONE,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useResetCreditOffer } from "../reset-credit.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { usePayerPlan, usePlanUsageReread } from "./agent-payer.js";

export function usagePayingHarness(
  payer: AgentPayer | undefined,
  agent: Pick<AgentSummary, "runtime" | "model">,
): Harness | undefined {
  const paying =
    payer === undefined || payer === AGENT_PAYER.API_KEY
      ? undefined
      : Object.values(RUNNER_HARNESS).find((harness) => planPayerOfHarness(harness) === payer);

  return paying ?? noticeHarnessOf(agent.runtime, agent.model);
}

export function UsageHoldMark({ hold }: { readonly hold: UsageHold }): React.JSX.Element {
  const now = useMinute();

  return (
    <span className="usage-hold-mark inline-flex flex-none items-center gap-icon-gap-compact text-caption-inline text-muted-foreground tabular-nums [&>svg]:size-ui-12 [&>svg]:text-attention">
      <GLYPH.TIME aria-hidden="true" />

      <span aria-hidden="true">{distanceText(Math.max(0, hold.resetsAt - now))}</span>

      <VisuallyHidden>{usageHoldWords(undefined, hold, now)}</VisuallyHidden>
    </span>
  );
}

function useHoldingPlan(
  harness: Harness | undefined,
  subscriptionId: string | undefined,
): SubscriptionKeySummary | undefined {
  const payer = harness === undefined ? undefined : planPayerOfHarness(harness);

  return usePayerPlan(payer, subscriptionId, subscriptionId === undefined, undefined)?.plan;
}

export function UsageHoldDock({
  hold,
  own,
  harness,
  subscriptionId,
  onSwitchModel,
  onOpenPlans,
}: {
  readonly hold: UsageHold;
  readonly own: boolean;
  readonly harness: Harness | undefined;
  readonly subscriptionId: string | undefined;
  readonly onSwitchModel: (() => void) | undefined;
  readonly onOpenPlans: ((provider: ModelProvider | undefined) => void) | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const provider = harness === undefined ? undefined : HARNESS_SPEC[harness].provider;
  const agent = harness === undefined ? undefined : usageLimitAgentOf(harness);
  const plan = useHoldingPlan(harness, subscriptionId);
  usePlanUsageReread(hold.resetsAt);
  const capPercent = plan !== undefined && planStopped(plan, now) ? plan.stopAtPercent : undefined;

  const reset = useResetCreditOffer(
    !hold.onCap && hold.resetsAt > now && subscriptionId !== undefined ? plan : undefined,
  );

  const adjusts = hold.onCap && own && onOpenPlans !== undefined;

  return (
    <div className={`usage-hold-dock ${COMPOSER_DOCK_CLASS}`}>
      <Banner
        look={BANNER_LOOK.INSET}
        tone={STATUS_TONE.ATTENTION}
        actions={
          onSwitchModel === undefined && !adjusts && reset === undefined ? undefined : (
            <div className="usage-hold-actions flex items-center gap-control-gap">
              {reset === undefined ? null : (
                <Button
                  size={BUTTON_SIZE.COMPACT}
                  variant={BUTTON_VARIANT.QUIET}
                  disabled={reset.busy}
                  onClick={reset.use}
                >
                  {reset.busy ? RESET_CREDIT_WORDS.RUNNING : RESET_CREDIT_WORDS.VERB}
                </Button>
              )}
              {adjusts ? (
                <Button
                  size={BUTTON_SIZE.COMPACT}
                  variant={BUTTON_VARIANT.QUIET}
                  onClick={() => onOpenPlans(provider)}
                >
                  {USAGE_HOLD_WORDS.ADJUST_CAP}
                </Button>
              ) : null}
              {onSwitchModel === undefined ? null : (
                <Button
                  size={BUTTON_SIZE.COMPACT}
                  variant={BUTTON_VARIANT.QUIET}
                  onClick={onSwitchModel}
                >
                  {USAGE_HOLD_WORDS.SWITCH_MODEL}
                </Button>
              )}
            </div>
          )
        }
      >
        {usageHoldWords(agent, hold, now, own ? capPercent : undefined)}
      </Banner>
      {reset?.dialog}
    </div>
  );
}
