import { agentPayerParts, payingOf } from "@repo/features/agent-payer-model";
import type { AgentBrief, AgentContext, AgentPayer, AgentUsage } from "@repo/features/agent-wire";
import {
  Fact,
  Facts,
  GAP,
  LAYOUT_ELEMENT,
  PROGRESS_RING_TONE,
  ProgressRing,
  type ProgressRingTone,
  Stack,
  useMinute,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useRef } from "react";
import type { Actor } from "../actor-model.js";
import {
  Context,
  ContextCacheUsage,
  ContextContent,
  ContextContentBody,
  ContextContentFooter,
  ContextContentHeader,
  ContextInputUsage,
  ContextOutputUsage,
  ContextTrigger,
} from "../ai-elements/context.js";
import type { AgentSpender } from "./agent-box.js";
import {
  CONTEXT_LEVEL,
  CONTEXT_PART,
  type ContextLevel,
  type ContextPart,
  contextHint,
  contextLevel,
  contextRows,
  contextShare,
  contextStats,
  rowCount,
  rowWidth,
} from "./agent-context-model.js";
import { PayerLimits, usePayerPlan } from "./agent-payer.js";

export const USAGE_LABEL = "Usage";

const MANAGER_COST = "This Manager's cost";

const AGENT_COST = "This agent's cost";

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

function ContextSections({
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
        <ContextContentBody>
          <PayerLimits
            parts={paid}
            provider={spender?.provider}
            owner={owner}
            plan={paidFrom?.plan}
          />
        </ContextContentBody>
      )}
      <ContextContentHeader>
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
      </ContextContentHeader>
      <ContextContentBody>
        <Facts>
          <ContextInputUsage />
          <ContextCacheUsage />
          <ContextOutputUsage />
          {contextStats(context, now).map((stat) => (
            <Fact key={stat.label} label={stat.label}>
              {stat.value}
            </Fact>
          ))}
        </Facts>
      </ContextContentBody>
      {paid?.cost === undefined ? null : (
        <ContextContentFooter>
          <Facts>
            <Fact label={spender?.manager === true ? MANAGER_COST : AGENT_COST}>
              <ReplayPrivate>{paid.cost}</ReplayPrivate>
            </Fact>
          </Facts>
        </ContextContentFooter>
      )}
    </>
  );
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

  if (context === undefined) return null;

  return (
    <div className="agent-context flex min-w-0" ref={root}>
      <Context
        usedTokens={context.inputTokens}
        maxTokens={context.windowTokens}
        usage={context}
        open={open}
        onOpenChange={onOpenChange}
      >
        <span className="agent-context-button flex">
          <ContextTrigger
            label={USAGE_LABEL}
            description={contextHint(context)}
            tone={LEVEL_TONE[contextLevel(context)]}
          />
        </span>
        <ContextContent label={USAGE_LABEL} anchor={root}>
          <ContextSections context={context} brief={brief} spending={spending} />
        </ContextContent>
      </Context>
    </div>
  );
}
