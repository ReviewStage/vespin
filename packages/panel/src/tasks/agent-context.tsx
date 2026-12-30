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
} from "@repo/features/agent-context-model";
import {
  type AgentCost,
  agentCost,
  contextFullLine,
  contextShare,
  contextTotalLine,
  type ModelCost,
  USAGE_WORDS,
} from "@repo/features/agent-usage-model";
import type { AgentBrief, AgentContext, AgentPayer, AgentUsage } from "@repo/features/agent-wire";
import {
  AnchoredPopover,
  DISCLOSURE_BODY,
  DISCLOSURE_SUMMARY,
  Disclosure,
  DisclosureBody,
  DisclosureChevron,
  DisclosureSummary,
  Fact,
  Facts,
  GLYPH_INK,
  GlyphSlot,
  IconButton,
  type MenuPanel,
  POPOVER_ALIGN,
  PopoverPanel,
  PROGRESS_RING_TONE,
  ProgressRing,
  type ProgressRingTone,
  Separator,
  Tooltip,
  useMinute,
} from "@repo/ui";
import { GLYPH, ICON_SIZE } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useId, useRef, useState } from "react";
import { HarnessMark } from "../harness-mark.js";
import { usePhoneRoom } from "../stage-room.js";

export interface AgentUsageRead {
  readonly usage: AgentUsage | undefined;
  readonly payer: AgentPayer | undefined;
  readonly payerSubscriptionId: string | undefined;
  readonly context: AgentContext | undefined;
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

function ContextFold({
  context,
  brief,
}: {
  context: AgentContext;
  brief: AgentBrief | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const now = useMinute();
  const rows = contextRows(context, brief);

  return (
    <Disclosure open={open} onOpenChange={setOpen}>
      <DisclosureSummary look={DISCLOSURE_SUMMARY.TRANSCRIPT}>
        <span className="flex w-full flex-col gap-control-gap text-caption">
          <span className="flex w-full items-center gap-ui-4 tabular-nums">
            <span className="font-ui-semibold text-foreground">{contextFullLine(context)}</span>
            <DisclosureChevron open={open} />
            <span className="ms-auto text-muted-foreground">{contextTotalLine(context)}</span>
          </span>
          <span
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
          </span>
        </span>
      </DisclosureSummary>
      <DisclosureBody inset={DISCLOSURE_BODY.NONE} glides>
        <div className="flex flex-col gap-block-gap pt-block-gap">
          <Facts>
            {rows.map((row) => (
              <Fact
                key={row.part}
                icon={<span className={`size-ui-8 rounded-ui-6 ${PART_GROUND[row.part]}`} />}
                label={row.label}
              >
                {rowCount(row)}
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
        </div>
      </DisclosureBody>
    </Disclosure>
  );
}

function ModelFact({ line }: { line: ModelCost }): React.JSX.Element {
  return (
    <Fact
      icon={line.provider === undefined ? undefined : <HarnessMark provider={line.provider} />}
      label={
        <span className="flex min-w-0 flex-col">
          <span className="text-foreground">{line.model}</span>
          {line.payer === undefined ? null : (
            <span className="flex items-center gap-ui-4">
              {line.onApiKey ? (
                <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.SMALL}>
                  <GLYPH.API_KEY />
                </GlyphSlot>
              ) : null}
              {line.payer}
            </span>
          )}
        </span>
      }
    >
      <span className="flex gap-ui-12">
        <span className="text-muted-foreground">{line.tokens}</span>
        {line.cost === undefined ? null : (
          <span className="min-w-ui-40 text-end">
            <ReplayPrivate>{line.cost}</ReplayPrivate>
          </span>
        )}
      </span>
    </Fact>
  );
}

function CostBody({ cost }: { cost: AgentCost }): React.JSX.Element {
  return (
    <>
      <Separator />
      <p className="m-0 flex justify-between gap-control-gap font-ui-semibold tabular-nums">
        <span>{USAGE_WORDS.COST}</span>
        <ReplayPrivate>{cost.total}</ReplayPrivate>
      </p>
      {cost.models.length === 0 ? null : (
        <Facts>
          {cost.models.map((line) => (
            <ModelFact key={line.key} line={line} />
          ))}
        </Facts>
      )}
    </>
  );
}

function UsageBody({
  context,
  brief,
  usage,
}: {
  context: AgentContext;
  brief: AgentBrief | undefined;
  usage: AgentUsage | undefined;
}): React.JSX.Element {
  const cost = agentCost(usage);

  return (
    <>
      <ContextFold context={context} brief={brief} />
      {cost === undefined ? null : <CostBody cost={cost} />}
    </>
  );
}

function UsageMenuPanel({
  context,
  brief,
  usage,
  onBack,
}: {
  context: AgentContext;
  brief: AgentBrief | undefined;
  usage: AgentUsage | undefined;
  onBack: () => void;
}): React.JSX.Element {
  const body = <UsageBody context={context} brief={brief} usage={usage} />;

  if (usePhoneRoom())
    return <div className="flex flex-col gap-block-gap p-ui-12 pb-ui-24 text-caption">{body}</div>;

  return (
    <PopoverPanel
      open
      title={USAGE_WORDS.USAGE}
      replayUnmasked
      onDismiss={onBack}
      onLeave={() => undefined}
    >
      {body}
    </PopoverPanel>
  );
}

export function usageMenuPanel(
  context: AgentContext,
  brief: AgentBrief | undefined,
  usage: AgentUsage | undefined,
): MenuPanel {
  return {
    label: USAGE_WORDS.USAGE,
    icon: <ContextRingIcon context={context} />,
    panel: ({ back }) => (
      <UsageMenuPanel context={context} brief={brief} usage={usage} onBack={back} />
    ),
  };
}

export function AgentContextRing({
  context,
  brief,
  usage,
  open: heldOpen,
  onOpenChange,
}: {
  context: AgentContext | undefined;
  brief: AgentBrief | undefined;
  usage: AgentUsage | undefined;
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
        <PopoverPanel
          open={open}
          id={popoverId}
          title={USAGE_WORDS.USAGE}
          replayUnmasked
          closeLabel="Close"
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        >
          <UsageBody context={context} brief={brief} usage={usage} />
        </PopoverPanel>
      </AnchoredPopover>
    </div>
  );
}
