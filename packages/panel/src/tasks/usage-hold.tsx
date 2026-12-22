import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { noticeHarnessOf, usageLimitAgentOf } from "@repo/features/agent-runtime-models";
import type { UsageHold } from "@repo/features/agent-status";
import { AGENT_PAYER, type AgentPayer, type AgentSummary } from "@repo/features/agent-wire";
import { HARNESS_SPEC, planPayerOfHarness } from "@repo/features/harness-spec";
import type { ModelProvider } from "@repo/features/models-wire";
import { planStopped } from "@repo/features/provider-key-wire";
import { distanceText } from "@repo/features/time-format";
import { USAGE_HOLD_WORDS, usageHoldWords } from "@repo/features/usage-limit-words";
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
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { usePayerPlan } from "./agent-payer.js";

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
      <ReplayUnmask>
        <span aria-hidden="true">{distanceText(Math.max(0, hold.resetsAt - now))}</span>
      </ReplayUnmask>
      <VisuallyHidden>{usageHoldWords(undefined, hold, now)}</VisuallyHidden>
    </span>
  );
}

function useCapPercent(
  harness: Harness | undefined,
  subscriptionId: string | undefined,
  now: number,
): number | undefined {
  const payer = harness === undefined ? undefined : planPayerOfHarness(harness);
  const plan = usePayerPlan(payer, subscriptionId, subscriptionId === undefined, undefined);

  return plan !== undefined && planStopped(plan, now) ? plan.stopAtPercent : undefined;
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
  const capPercent = useCapPercent(harness, subscriptionId, now);
  const adjusts = hold.onCap && own && onOpenPlans !== undefined;

  return (
    <div className={`usage-hold-dock ${COMPOSER_DOCK_CLASS}`}>
      <Banner
        look={BANNER_LOOK.INSET}
        tone={STATUS_TONE.ATTENTION}
        actions={
          onSwitchModel === undefined && !adjusts ? undefined : (
            <div className="usage-hold-actions flex items-center gap-control-gap">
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
        <ReplayUnmask>
          {usageHoldWords(agent, hold, now, own ? capPercent : undefined)}
        </ReplayUnmask>
      </Banner>
    </div>
  );
}
