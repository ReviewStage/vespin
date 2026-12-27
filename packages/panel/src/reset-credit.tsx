import {
  RESET_CREDIT_OUTCOME,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { dateOfText } from "@repo/features/time-format";
import {
  offersResetCredit,
  RESET_CREDIT_WORDS,
  resetCreditPressWords,
  resetCreditQuestionBody,
} from "@repo/features/usage-limit-words";
import { countWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  HoverCard,
  HoverCardHead,
  HoverCardList,
  HoverCardNote,
  HoverCardRow,
  HoverCardRule,
  useConfirmDialog,
  useMinute,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { usePreferencesWorkspace } from "./account-choices.js";
import { askAct } from "./act.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "./confirm-act.js";
import { confirmFailure } from "./failure-report.js";

const WORDS = {
  ...RESET_CREDIT_WORDS,
  EACH: "Each resets your 5-hour and weekly limits.",
  USED_NEXT: "Used next",
  NO_EXPIRY: "Doesn't expire",
  LISTED: "Resets",
} as const;

function ResetCreditRows({ plan }: { plan: SubscriptionKeySummary }): React.JSX.Element | null {
  const now = useMinute();
  const expiries = plan.resetCreditExpiries;

  if (expiries === undefined || expiries.length === 0) return null;

  return (
    <HoverCardList label={WORDS.LISTED}>
      {expiries.map((at, index) => (
        <li key={index}>
          <HoverCardRow
            label={at === null ? WORDS.NO_EXPIRY : `Expires ${dateOfText(at, now)}`}
            end={index === 0 && expiries.length > 1 ? WORDS.USED_NEXT : undefined}
          />
        </li>
      ))}
    </HoverCardList>
  );
}

export function ResetCreditCard({ plan }: { plan: SubscriptionKeySummary }): React.JSX.Element {
  const credits = plan.resetCredits ?? 0;
  const listed = (plan.resetCreditExpiries?.length ?? 0) > 0;

  return (
    <HoverCard>
      <HoverCardHead
        name={countWords(credits, { one: "reset", many: "resets" })}
        sub={plan.label ?? plan.email}
      />
      <HoverCardNote>{WORDS.EACH}</HoverCardNote>
      {listed ? <HoverCardRule /> : null}
      <ResetCreditRows plan={plan} />
    </HoverCard>
  );
}

const NO_WORKSPACE = "No workspace is shown to spend the reset credit in.";

export interface ResetCreditOffer {
  readonly words: string;
  readonly use: () => void;
  readonly busy: boolean;
  readonly dialog: ReactNode;
}

export function useResetCreditOffer(
  plan: SubscriptionKeySummary | undefined,
): ResetCreditOffer | undefined {
  const offered = offersResetCredit(plan);
  const key = useRef("");
  const [askedOn, setAskedOn] = useState<string | undefined>(undefined);

  const workspaceId = usePreferencesWorkspace();

  const spend = useMutation({
    mutationFn: (subscriptionId: string) =>
      workspaceId === undefined
        ? Promise.reject(new Error(NO_WORKSPACE))
        : askAct(ACT_KIND.PROVIDER_KEYS_USE_RESET_CREDIT, {
            subscriptionId,
            idempotencyKey: key.current,
            workspaceId,
          }),
  });

  const act = useConfirmAct(spend, {
    send: () => (askedOn === undefined ? Promise.resolve() : spend.mutateAsync(askedOn)),
    answered: (answer): ActionResult =>
      "failure" in answer || answer.resetCredit === undefined
        ? { status: ACTION_RESULT_STATUS.REJECTED, reason: WORDS.NOT_SPENT }
        : answer.resetCredit === RESET_CREDIT_OUTCOME.NO_CREDIT
          ? { status: ACTION_RESULT_STATUS.REJECTED, reason: WORDS.NO_CREDIT }
          : ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const asked = useConfirmDialog(act, confirmFailure(FAILURE_SURFACE.ACT), {
    subject: offered && askedOn !== undefined && plan.id === askedOn,
  });

  if (!offered) return undefined;
  const words = resetCreditPressWords(plan.resetCredits ?? 0);

  return {
    words,
    busy: asked.busy,
    use: () => {
      key.current = crypto.randomUUID();
      setAskedOn(plan.id);
      asked.ask();
    },
    dialog: (
      <ConfirmDialog
        open
        confirm={asked}
        question={{
          title: `${words}?`,
          body: resetCreditQuestionBody(plan),
          bodyReplayMasked: true,
          verb: WORDS.VERB,
          running: WORDS.RUNNING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      >
        <ResetCreditRows plan={plan} />
      </ConfirmDialog>
    ),
  };
}
