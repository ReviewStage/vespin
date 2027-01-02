import {
  RESET_CREDIT_OUTCOME,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import {
  offersResetCredit,
  RESET_CREDIT_WORDS,
  resetCreditPressWords,
  resetCreditQuestionBody,
} from "@repo/features/usage-limit-words";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, ConfirmAsk, type UsageLimitReset } from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { type ReactElement, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useWrite } from "../use-write.js";

interface ResetCreditSpend {
  readonly offer: (plan: SubscriptionKeySummary | undefined) => UsageLimitReset | undefined;
  readonly ask: ReactElement | null;
}

interface AskedSpend {
  readonly subscriptionId: string;
  readonly words: string;
  readonly body: string;
  readonly idempotencyKey: string;
}

export function useResetCreditSpend(workspace?: string | undefined): ResetCreditSpend {
  const acts = useHostActs();
  const write = useWrite();
  const chosen = useTasksWorkspace()?.id;
  const workspaceId = workspace ?? chosen;
  const [asked, setAsked] = useState<AskedSpend | undefined>(undefined);
  const [spending, setSpending] = useState<ReadonlySet<string>>(new Set());

  const spend = ({ subscriptionId, idempotencyKey }: AskedSpend) =>
    workspaceId === undefined
      ? undefined
      : void write(
          () => {
            setSpending((ids) => new Set([...ids, subscriptionId]));

            return Promise.resolve(
              acts[ACT_KIND.PROVIDER_KEYS_USE_RESET_CREDIT]({
                subscriptionId,
                idempotencyKey,
                workspaceId,
              }),
            ).finally(() =>
              setSpending((ids) => new Set([...ids].filter((id) => id !== subscriptionId))),
            );
          },
          {
            refused: (answer) =>
              "failure" in answer || answer.resetCredit === undefined
                ? RESET_CREDIT_WORDS.NOT_SPENT
                : answer.resetCredit === RESET_CREDIT_OUTCOME.NO_CREDIT
                  ? RESET_CREDIT_WORDS.NO_CREDIT
                  : undefined,
            retry: (answer) =>
              !("resetCredit" in answer) || answer.resetCredit !== RESET_CREDIT_OUTCOME.NO_CREDIT,
            went: BUZZ.SUCCESS,
          },
        );

  const ask =
    asked === undefined ? null : (
      <ConfirmAsk
        title={`${asked.words}?`}
        message={asked.body}
        act={RESET_CREDIT_WORDS.VERB}
        destructive
        presented
        onAct={() => {
          setAsked(undefined);
          spend(asked);
        }}
        onDismiss={() => setAsked(undefined)}
      />
    );

  const offer = (plan: SubscriptionKeySummary | undefined): UsageLimitReset | undefined =>
    offersResetCredit(plan)
      ? {
          busy: spending.has(plan.id),
          use: () =>
            setAsked({
              subscriptionId: plan.id,
              words: resetCreditPressWords(plan.resetCredits ?? 0),
              body: resetCreditQuestionBody(plan),
              idempotencyKey: randomUUID(),
            }),
        }
      : undefined;

  return { offer, ask };
}
