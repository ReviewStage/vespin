import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  agentPayerParts,
  PAYER_MARK,
  type PayerMark,
  type PayerParts,
  payerPlanOf,
  planWordsOf,
} from "@repo/features/agent-payer-model";
import { AGENT_PAYER, type AgentPayer, type AgentUsage } from "@repo/features/agent-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import { planUsageMeters } from "@repo/features/plan-usage-model";
import type { SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { GLYPH_INK, GlyphSlot, type MenuLastLine, OutsideLink, useMinute } from "@repo/ui";
import { ICON_SIZE, KeyRoundIcon, LaptopIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import type { Actor } from "../actor-model.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { HarnessMark } from "../harness-mark.js";
import { providerKeysQuery } from "../live-reads.js";
import { USAGE_METERS_WIDTH, UsageMeters } from "../usage-meters.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useOpenLink } from "./use-open-link.js";

const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

const MANAGE_USAGE = "Manage usage";

const YOUR = "Your";

function ManageUsageLink(): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <OutsideLink href={CHATGPT_USAGE_URL} open={openLink}>
      {MANAGE_USAGE}
    </OutsideLink>
  );
}

function PayerGlyph({
  mark,
  provider,
}: {
  mark: PayerMark;
  provider: ModelProvider | undefined;
}): React.JSX.Element {
  if (mark === PAYER_MARK.PLAN && provider !== undefined)
    return <HarnessMark provider={provider} />;

  if (mark === PAYER_MARK.MAC) return <LaptopIcon />;

  return <KeyRoundIcon />;
}

function PayerWords({
  parts,
  owner,
}: {
  parts: PayerParts;
  owner: Actor | undefined;
}): React.JSX.Element {
  if (!parts.owned) return <>{parts.words}</>;

  if (owner === undefined) return <>{`${YOUR} ${parts.words}`}</>;

  return (
    <ActorLine>
      <ReplayPrivate>
        <ActorRef actor={owner} possessive />
      </ReplayPrivate>
      {` ${parts.words}`}
    </ActorLine>
  );
}

export interface PayerPlan {
  readonly plan: SubscriptionKeySummary;
  readonly words: string;
}

export function usePayerPlan(
  payer: AgentPayer | undefined,
  subscriptionId: string | undefined,
  next: boolean,
  owner: Actor | undefined,
): PayerPlan | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const keys = useQuery(providerKeysQuery(accountId, usePreferencesWorkspace())).data;

  const subscriptions = keys?.subscriptions ?? [];
  const plan = payerPlanOf(payer, subscriptions, subscriptionId, next, owner !== undefined);

  return plan === undefined ? undefined : { plan, words: planWordsOf(plan, subscriptions) };
}

export function usePlanUsageReread(shownAt: number | boolean): void {
  const { retry } = useProviderKeys(usePreferencesWorkspace());

  useEffect(() => {
    if (shownAt !== false) void retry();
  }, [shownAt, retry]);
}

export function payerLastLine(
  payer: AgentPayer | undefined,
  provider: ModelProvider | undefined,
  usage: AgentUsage | undefined,
  owner: Actor | undefined,
  paidFrom?: PayerPlan | undefined,
): MenuLastLine | undefined {
  const parts = agentPayerParts(payer, provider, usage?.costUsd, paidFrom?.words);

  if (parts === undefined) return undefined;
  const meters = paidFrom === undefined ? undefined : planUsageMeters(paidFrom.plan, Date.now());

  const line = {
    glyph: <PayerGlyph mark={parts.mark} provider={provider} />,
    words: <PayerWords parts={parts} owner={owner} />,
    masked: parts.masked,
    ...(meters === undefined
      ? undefined
      : {
          below: (
            <UsageMeters rows={meters.rows} heard={meters.heard} width={USAGE_METERS_WIDTH.FILL} />
          ),
        }),
  };

  const manages = payer === AGENT_PAYER.CHATGPT_SUBSCRIPTION && owner === undefined;

  if (!manages) return parts.cost === undefined ? line : { ...line, end: parts.cost };

  return {
    ...line,
    end:
      parts.cost === undefined ? (
        <ManageUsageLink />
      ) : (
        <span className="inline-flex items-center gap-control-gap">
          <span className="tabular-nums">{parts.cost}</span>
          <ManageUsageLink />
        </span>
      ),
  };
}

export function PayerLimits({
  parts,
  provider,
  owner,
  plan,
}: {
  parts: PayerParts;
  provider: ModelProvider | undefined;
  owner: Actor | undefined;
  plan: SubscriptionKeySummary | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const meters = plan === undefined ? undefined : planUsageMeters(plan, now);

  return (
    <div className="agent-usage-plan flex min-w-0 flex-col gap-control-gap">
      <p className="m-0 flex min-w-0 items-center gap-icon-gap font-ui-semibold">
        <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.SMALL}>
          <PayerGlyph mark={parts.mark} provider={provider} />
        </GlyphSlot>
        <span className="min-w-0 wrap-anywhere">
          <ReplayPrivate>
            <PayerWords parts={parts} owner={owner} />
          </ReplayPrivate>
        </span>
      </p>
      {meters === undefined ? null : (
        <ReplayPrivate>
          <UsageMeters rows={meters.rows} heard={meters.heard} width={USAGE_METERS_WIDTH.FILL} />
        </ReplayPrivate>
      )}
    </div>
  );
}
