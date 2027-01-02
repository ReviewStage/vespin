import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  agentPayerParts,
  PAYER_MARK,
  type PayerMark,
  type PayerParts,
  payerPlanOf,
  payerWords,
  planWordsOf,
} from "@repo/features/agent-payer-model";
import { AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import { planUsageMeters } from "@repo/features/plan-usage-model";
import type { SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { heldValue } from "@repo/host/held-read";
import { providerKeysQuery, useRead } from "@repo/host/react";
import {
  type MenuLastLine,
  OutsideLink,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { KeyRoundIcon, LaptopIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useEffect } from "react";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import type { Actor } from "../actor-model.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { HarnessMark } from "../harness-mark.js";
import { USAGE_METERS_WIDTH, UsageMeters } from "../usage-meters.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useOpenLink } from "./use-open-link.js";

const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

const MANAGE_USAGE = "Manage usage";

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
  if (!parts.owned || owner === undefined) return <>{payerWords(parts)}</>;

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
  const keys = heldValue(useRead(providerKeysQuery(accountId, usePreferencesWorkspace())));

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
  owner: Actor | undefined,
  paidFrom?: PayerPlan | undefined,
): MenuLastLine | undefined {
  const parts = agentPayerParts(payer, provider, paidFrom?.words);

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

  return manages ? { ...line, end: <ManageUsageLink /> } : line;
}

export function notedLastLine(
  line: MenuLastLine | undefined,
  note: string | undefined,
): MenuLastLine | undefined {
  if (note === undefined) return line;

  if (line === undefined) return { words: note };

  return {
    ...line,
    below: (
      <div className="flex flex-col gap-ui-6">
        {line.below}
        <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {note}
        </Text>
      </div>
    ),
  };
}
