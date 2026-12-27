import { agentPayerParts, payingOf } from "@repo/features/agent-payer-model";
import {
  contextFullLine,
  contextShare,
  contextTotalLine,
  USAGE_WORDS,
} from "@repo/features/agent-usage-model";
import type { AgentBrief, AgentContext, AgentPayer, AgentUsage } from "@repo/features/agent-wire";
import {
  Fact,
  Facts,
  HoverPopover,
  IconButton,
  PROGRESS_TONE,
  PROGRESS_WIDTH,
  Progress,
  ProgressRing,
  type ProgressTone,
  Separator,
  useMinute,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useRef } from "react";
import type { Actor } from "../actor-model.js";
import type { AgentSpender } from "./agent-box.js";
import {
  CONTEXT_LEVEL,
  type ContextLevel,
  contextHint,
  contextLevel,
  contextRows,
  contextStats,
} from "./agent-context-model.js";
import { PayerLimits, usePayerPlan, usePlanUsageReread } from "./agent-payer.js";

export interface AgentUsageRead {
  readonly usage: AgentUsage | undefined;
  readonly payer: AgentPayer | undefined;
  readonly payerSubscriptionId: string | undefined;
  readonly context: AgentContext | undefined;
}

export interface AgentSpending extends Omit<AgentUsageRead, "context"> {
  readonly spender: AgentSpender | undefined;
  readonly owner: Actor | undefined;
}

const LEVEL_TONE = {
  [CONTEXT_LEVEL.ROOM]: PROGRESS_TONE.MUTED,
  [CONTEXT_LEVEL.NEAR]: PROGRESS_TONE.ATTENTION,
  [CONTEXT_LEVEL.OVER]: PROGRESS_TONE.DANGER,
} as const satisfies Record<ContextLevel, ProgressTone>;

export function ContextRingIcon({ context }: { context: AgentContext }): React.JSX.Element {
  return <ProgressRing share={contextShare(context)} tone={LEVEL_TONE[contextLevel(context)]} />;
}

function ContextBody({
  context,
  brief,
  spending,
}: {
  context: AgentContext;
  brief: AgentBrief | undefined;
  spending: AgentSpending;
}): React.JSX.Element {
  const now = useMinute();
  const { usage, payer, payerSubscriptionId, spender, owner } = spending;

  const paying = payingOf({
    recorded: payer ?? usage?.payer,
    subscriptionId: payerSubscriptionId,
    runtime: spender?.runtime,
    provider: spender?.provider,
  });

  const paidFrom = usePayerPlan(paying.payer, paying.subscriptionId, paying.next, owner);
  const paid = agentPayerParts(paying.payer, spender?.provider, usage?.costUsd, paidFrom?.words);

  return (
    <div className="flex min-h-0 w-popover-regular max-w-(--available-width) flex-col gap-block-gap overflow-y-auto overscroll-contain p-card-inset-snug text-caption">
      {paid === undefined ? null : (
        <>
          <PayerLimits
            parts={paid}
            provider={spender?.provider}
            owner={owner}
            plan={paidFrom?.plan}
          />
          <Separator />
        </>
      )}
      <p className="m-0 flex justify-between gap-control-gap tabular-nums">
        <span className="font-ui-semibold">{contextFullLine(context)}</span>
        <span className="text-muted-foreground">{contextTotalLine(context)}</span>
      </p>
      <Progress
        value={contextShare(context) * 100}
        tone={LEVEL_TONE[contextLevel(context)]}
        width={PROGRESS_WIDTH.FILL}
        label="Context used"
      />
      <Facts>
        {contextRows(context, brief).map((row) => (
          <Fact key={row.label} label={row.label}>
            {row.value}
          </Fact>
        ))}
      </Facts>
      <Facts ruled>
        {contextStats(context, now).map((stat) => (
          <Fact key={stat.label} label={stat.label}>
            {stat.value}
          </Fact>
        ))}
      </Facts>
      {paid?.cost === undefined ? null : (
        <Facts ruled>
          <Fact
            label={
              spending.spender?.manager === true ? USAGE_WORDS.MANAGER_COST : USAGE_WORDS.AGENT_COST
            }
          >
            <ReplayPrivate>{paid.cost}</ReplayPrivate>
          </Fact>
        </Facts>
      )}
    </div>
  );
}

function shownPress(root: HTMLElement | null): HTMLElement | null {
  const actions = root?.closest<HTMLElement>(".message-box-actions");

  const presses = actions?.querySelectorAll<HTMLElement>(
    ".agent-context-button button, .message-box-more button",
  );

  return [...(presses ?? [])].find((press) => press.getClientRects().length > 0) ?? null;
}

export function AgentContextRing({
  context,
  brief,
  spending,
  open,
  onOpenChange,
}: {
  context: AgentContext | undefined;
  brief: AgentBrief | undefined;
  spending: AgentSpending;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element | null {
  const root = useRef<HTMLDivElement>(null);
  usePlanUsageReread(open);

  if (context === undefined) return null;

  return (
    <div className="agent-context flex min-w-0" ref={root}>
      <span className="agent-context-button flex">
        <HoverPopover
          title={USAGE_WORDS.USAGE}
          trigger={
            <IconButton
              icon={<ContextRingIcon context={context} />}
              label={USAGE_WORDS.USAGE}
              aria-description={contextHint(context)}
            />
          }
          open={open}
          onOpenChange={onOpenChange}
          anchor={root}
          side="top"
          align="end"
          finalFocus={() => shownPress(root.current)}
        >
          <ContextBody context={context} brief={brief} spending={spending} />
        </HoverPopover>
      </span>
    </div>
  );
}
