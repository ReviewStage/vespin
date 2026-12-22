import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { noticeHarnessOf, usageLimitAgentOf } from "@repo/features/agent-runtime-models";
import type { UsageHold } from "@repo/features/agent-status";
import { AGENT_PAYER, type AgentPayer, type AgentSummary } from "@repo/features/agent-wire";
import { HARNESS_SPEC, planPayerOfHarness } from "@repo/features/harness-spec";
import type { ModelProvider } from "@repo/features/models-wire";
import { distanceText } from "@repo/features/time-format";
import {
  USAGE_HOLD_WORDS,
  usageHoldNext,
  usageHoldResets,
  usageHoldTitle,
} from "@repo/features/usage-limit-words";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  STATUS_TONE,
  Tooltip,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";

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

interface HeldUsage {
  readonly hold: UsageHold;
  readonly own: boolean;
}

export function UsageHoldMark({ hold, own }: HeldUsage): React.JSX.Element {
  const now = useMinute();
  const { resetsAt } = hold;
  const title = usageHoldTitle(undefined, hold, own);
  const resets = usageHoldResets(resetsAt, now);

  return (
    <Tooltip label={`${title}. ${resets}`}>
      <span className="usage-hold-mark inline-flex flex-none items-center gap-icon-gap-compact text-caption-inline text-muted-foreground tabular-nums [&>svg]:size-ui-12 [&>svg]:text-attention">
        <GLYPH.TIME aria-hidden="true" />
        <ReplayUnmask>
          <span aria-hidden="true">{distanceText(resetsAt - now)}</span>
        </ReplayUnmask>
        <VisuallyHidden>{`${title}. ${resets}`}</VisuallyHidden>
      </span>
    </Tooltip>
  );
}

export function UsageHoldDock({
  hold,
  own,
  harness,
  onSwitchModel,
  onOpenPlans,
}: HeldUsage & {
  readonly harness: Harness | undefined;
  readonly onSwitchModel: (() => void) | undefined;
  readonly onOpenPlans: ((provider: ModelProvider | undefined) => void) | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const provider = harness === undefined ? undefined : HARNESS_SPEC[harness].provider;
  const agent = harness === undefined ? undefined : usageLimitAgentOf(harness);
  const adjusts = hold.onCap && own && onOpenPlans !== undefined;

  return (
    <div className={`usage-hold-dock ${COMPOSER_DOCK_CLASS}`}>
      <Banner
        look={BANNER_LOOK.INSET}
        tone={STATUS_TONE.ATTENTION}
        glyph={<GLYPH.TIME />}
        actions={
          onSwitchModel === undefined && !adjusts ? undefined : (
            <>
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
            </>
          )
        }
      >
        <ReplayUnmask>{`${usageHoldTitle(agent, hold, own)}. ${usageHoldNext(hold.resetsAt, now)}`}</ReplayUnmask>
      </Banner>
    </div>
  );
}
