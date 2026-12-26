import { signedInAccountId } from "@repo/credentials/snapshot";
import { AGENT_PAYER, type AgentPayer, type AgentUsage } from "@repo/features/agent-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import type { SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { GLYPH_INK, GlyphSlot, type MenuLastLine, OutsideLink } from "@repo/ui";
import { ICON_SIZE, KeyRoundIcon, LaptopIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { usePreferencesWorkspace } from "../account-choices.js";
import type { Actor } from "../actor-model.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { HarnessMark } from "../harness-mark.js";
import { providerKeysQuery } from "../live-reads.js";
import { planUsageMeters } from "../plan-usage.js";
import { USAGE_METERS_WIDTH, UsageMeters } from "../usage-meters.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import {
  agentPayerParts,
  PAYER_MARK,
  type PayerMark,
  type PayerParts,
  payerPlanOf,
  planNameOf,
} from "./agent-model.js";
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

export function usePayerPlan(
  payer: AgentPayer | undefined,
  subscriptionId: string | undefined,
  next: boolean,
  owner: Actor | undefined,
): SubscriptionKeySummary | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const keys = useQuery(providerKeysQuery(accountId, usePreferencesWorkspace())).data;

  return payerPlanOf(payer, keys?.subscriptions, subscriptionId, next, owner !== undefined);
}

export function payerLastLine(
  payer: AgentPayer | undefined,
  provider: ModelProvider | undefined,
  usage: AgentUsage | undefined,
  owner: Actor | undefined,
  plan?: SubscriptionKeySummary | undefined,
): MenuLastLine | undefined {
  const parts = agentPayerParts(payer, provider, usage?.costUsd, planNameOf(plan));

  if (parts === undefined) return undefined;
  const meters = plan === undefined ? undefined : planUsageMeters(plan, Date.now());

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

export function PayerValue({
  payer,
  provider,
  usage,
  owner,
  planName,
}: {
  payer: AgentPayer;
  provider: ModelProvider | undefined;
  usage: AgentUsage | undefined;
  owner: Actor | undefined;
  planName?: string | undefined;
}): React.JSX.Element | null {
  const parts = agentPayerParts(payer, provider, usage?.costUsd, planName);

  if (parts === undefined) return null;
  const words = <PayerWords parts={parts} owner={owner} />;

  return (
    <span className="flex min-w-0 flex-1 items-center gap-control-gap">
      <span className="inline-flex min-w-0 flex-1 items-center gap-icon-gap">
        <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.SMALL}>
          <PayerGlyph mark={parts.mark} provider={provider} />
        </GlyphSlot>
        <span className="min-w-0">
          {parts.masked ? <ReplayPrivate>{words}</ReplayPrivate> : words}
        </span>
      </span>
      {parts.cost === undefined ? null : (
        <span className="flex-none tabular-nums">{parts.cost}</span>
      )}
    </span>
  );
}
