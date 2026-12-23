import { signedInAccountId } from "@repo/credentials/snapshot";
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
  usageLimitPauseStanding,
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
  UsageLimitNotice,
  useConfirmDialog,
  useMinute,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import type { UsageLimitNotice as Notice } from "@repo/wire/ui-messages";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useRef, useState } from "react";
import { usePreferencesWorkspace } from "./account-choices.js";
import { askAct } from "./act.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "./confirm-act.js";
import { confirmFailure } from "./failure-report.js";
import { providerKeysQuery } from "./live-reads.js";
import { TranscriptAgent } from "./tasks/transcript-agent.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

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

  const asked = useConfirmDialog(
    { subject: offered && askedOn !== undefined && plan.id === askedOn, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.ACT),
  );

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
          replayUnmasked: true,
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

function useOwnPlan(planId: string | undefined): SubscriptionKeySummary | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const keys = useQuery(providerKeysQuery(accountId, usePreferencesWorkspace())).data;

  return planId === undefined ? undefined : keys?.subscriptions?.find((one) => one.id === planId);
}

const TranscriptPlan = createContext<string | undefined>(undefined);

export function TranscriptAgentOn({
  agentId,
  planId,
  children,
}: {
  agentId: string | undefined;
  planId: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <TranscriptAgent value={agentId}>
      <TranscriptPlan value={planId}>{children}</TranscriptPlan>
    </TranscriptAgent>
  );
}

export function TranscriptUsageLimitNotice({ notice }: { notice: Notice }): React.JSX.Element {
  const plan = useOwnPlan(useContext(TranscriptPlan));
  const now = useMinute();

  const offer = useResetCreditOffer(usageLimitPauseStanding(notice, now) ? plan : undefined);

  return (
    <>
      <UsageLimitNotice notice={notice} reset={offer} />
      {offer?.dialog}
    </>
  );
}
