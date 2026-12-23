import { RESET_CREDIT_OUTCOME } from "@repo/features/provider-key-wire";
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
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { useHostActs } from "../host/host-provider.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useWrite } from "../use-write.js";

interface ResetCreditOffer {
  readonly reset: UsageLimitReset | undefined;
  readonly ask: ReactElement | null;
}

interface AskedSpend {
  readonly subscriptionId: string;
  readonly words: string;
  readonly body: string;
  readonly idempotencyKey: string;
}

export function useResetCredit(planId: string | undefined, wanted: boolean): ResetCreditOffer {
  const acts = useHostActs();
  const write = useWrite();
  const workspaceId = useTasksWorkspace()?.id;
  const keys = useAgentKeys(wanted && planId !== undefined).answer;

  const plan =
    planId === undefined ? undefined : keys?.subscriptions?.find((one) => one.id === planId);

  const [asked, setAsked] = useState<AskedSpend | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const spend = ({ subscriptionId, idempotencyKey }: AskedSpend) =>
    workspaceId === undefined
      ? undefined
      : void write(
          () => {
            setBusy(true);

            return Promise.resolve(
              acts[ACT_KIND.PROVIDER_KEYS_USE_RESET_CREDIT]({
                subscriptionId,
                idempotencyKey,
                workspaceId,
              }),
            ).finally(() => setBusy(false));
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

  if (!wanted || !offersResetCredit(plan)) return { reset: undefined, ask };
  const words = resetCreditPressWords(plan.resetCredits ?? 0);

  return {
    reset: {
      words,
      running: RESET_CREDIT_WORDS.RUNNING,
      busy,
      use: () =>
        setAsked({
          subscriptionId: plan.id,
          words,
          body: resetCreditQuestionBody(plan),
          idempotencyKey: randomUUID(),
        }),
    },
    ask,
  };
}
