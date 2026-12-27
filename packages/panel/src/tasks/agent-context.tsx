import { agentPayerParts, payingOf } from "@repo/features/agent-payer-model";
import {
  contextFullLine,
  contextShare,
  contextTotalLine,
  USAGE_WORDS,
} from "@repo/features/agent-usage-model";
import type { AgentBrief, AgentContext, AgentPayer, AgentUsage } from "@repo/features/agent-wire";
import {
  AnchoredPopover,
  Fact,
  Facts,
  GAP,
  IconButton,
  LAYOUT_ELEMENT,
  type MenuPanel,
  POPOVER_ALIGN,
  PopoverPanel,
  PROGRESS_RING_TONE,
  ProgressRing,
  type ProgressRingTone,
  Separator,
  Stack,
  Tooltip,
  useMinute,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useId, useRef, useState } from "react";
import type { Actor } from "../actor-model.js";
import type { AgentSpender } from "./agent-box.js";
import {
  CONTEXT_LEVEL,
  CONTEXT_PART,
  type ContextLevel,
  type ContextPart,
  contextHint,
  contextLevel,
  contextRows,
  contextStats,
  rowCount,
  rowWidth,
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
  [CONTEXT_LEVEL.ROOM]: PROGRESS_RING_TONE.MUTED,
  [CONTEXT_LEVEL.NEAR]: PROGRESS_RING_TONE.ATTENTION,
  [CONTEXT_LEVEL.OVER]: PROGRESS_RING_TONE.DANGER,
} as const satisfies Record<ContextLevel, ProgressRingTone>;

const PART_GROUND = {
  [CONTEXT_PART.SYSTEM_PROMPT]: "bg-chart-2",
  [CONTEXT_PART.TOOL_DEFINITIONS]: "bg-chart-1",
  [CONTEXT_PART.BRIEF]: "bg-chart-3",
  [CONTEXT_PART.CONVERSATION]: "bg-muted-foreground",
} as const satisfies Record<ContextPart, string>;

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
  const rows = contextRows(context, brief);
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
    <>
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
      <div
        className="flex h-1.5 gap-list-gap overflow-hidden rounded-ui-full bg-fill-strong"
        aria-hidden="true"
      >
        {rows.map((row) => (
          <span
            key={row.part}
            className={`flex-none ${PART_GROUND[row.part]}`}
            data-part={row.part}
            style={{ width: `${rowWidth(row, context)}%` }}
          />
        ))}
      </div>
      <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.ITEM}>
        {rows.map((row) => (
          <li key={row.part} className="flex items-center gap-icon-gap" data-part={row.part}>
            <span
              className={`size-ui-8 flex-none rounded-ui-6 ${PART_GROUND[row.part]}`}
              aria-hidden="true"
            />
            <span className="m-0 min-w-0 flex-1 text-muted-foreground">{row.label}</span>
            <span className="m-0 tabular-nums">{rowCount(row)}</span>
          </li>
        ))}
      </Stack>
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
    </>
  );
}

function ContextPopover({
  open,
  id,
  context,
  brief,
  spending,
  back = false,
  onClose,
  onLeave,
}: {
  open: boolean;
  id: string;
  back?: boolean | undefined;
  context: AgentContext;
  brief: AgentBrief | undefined;
  spending: AgentSpending;
  onClose: () => void;
  onLeave: (left: EventTarget | null) => void;
}): React.JSX.Element {
  usePlanUsageReread(open);

  return (
    <PopoverPanel
      open={open}
      id={id}
      title={USAGE_WORDS.USAGE}
      replayUnmasked
      closeLabel={back ? undefined : "Close"}
      onDismiss={onClose}
      onLeave={onLeave}
    >
      <ContextBody context={context} brief={brief} spending={spending} />
    </PopoverPanel>
  );
}

function UsageMenuPanel({
  context,
  brief,
  spending,
  onBack,
}: {
  context: AgentContext;
  brief: AgentBrief | undefined;
  spending: AgentSpending;
  onBack: () => void;
}): React.JSX.Element {
  return (
    <ContextPopover
      open
      back
      id={useId()}
      context={context}
      brief={brief}
      spending={spending}
      onClose={onBack}
      onLeave={() => undefined}
    />
  );
}

export function usageMenuPanel(
  context: AgentContext,
  brief: AgentBrief | undefined,
  spending: AgentSpending,
): MenuPanel {
  return {
    label: USAGE_WORDS.USAGE,
    icon: <ContextRingIcon context={context} />,
    panel: ({ back }) => (
      <UsageMenuPanel context={context} brief={brief} spending={spending} onBack={back} />
    ),
  };
}

export function AgentContextRing({
  context,
  brief,
  spending,
  open: heldOpen,
  onOpenChange,
}: {
  context: AgentContext | undefined;
  brief: AgentBrief | undefined;
  spending: AgentSpending;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
}): React.JSX.Element | null {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = heldOpen ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  const popoverId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  if (context === undefined) return null;

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="agent-context relative flex min-w-0" ref={root}>
      <span className="agent-context-button flex" data-level={contextLevel(context)}>
        <Tooltip label={contextHint(context)}>
          <IconButton
            ref={trigger}
            icon={<ContextRingIcon context={context} />}
            label={USAGE_WORDS.USAGE}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? popoverId : undefined}
            onClick={() => setOpen(!open)}
          />
        </Tooltip>
      </span>
      <AnchoredPopover open={open} align={POPOVER_ALIGN.END}>
        <ContextPopover
          open={open}
          id={popoverId}
          context={context}
          brief={brief}
          spending={spending}
          onClose={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        />
      </AnchoredPopover>
    </div>
  );
}
