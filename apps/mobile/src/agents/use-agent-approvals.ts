import {
  ALWAYS_ALLOW,
  type AlwaysAllow,
  alwaysAllowOf,
  answerFailedOf,
  HELD_WORDS,
  type HeldAsk,
  heldAbout,
  heldWith,
  markedAsk,
  pressedAsk,
  SETTLED_WORD,
  sameHeld,
  toolAlwaysWords,
  waitingOnYouWords,
} from "@repo/features/agent-approval-model";
import type { AgentPendingApproval } from "@repo/features/agent-approval-wire";
import {
  AGENT_CALL_FAILURE,
  type AgentApprovalAnswerView,
  type agentApprovalAnswerParamsSchema,
} from "@repo/features/agent-view";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { allowedCommandWords } from "@repo/features/allowed-command-model";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import {
  BUZZ,
  HELD_ANSWER,
  HELD_OFFER,
  type HeldAnswer,
  type HeldCall,
  type HeldOffer,
} from "@repo/ui-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

type Held = HeldAsk<HeldAnswer, string>;

const NO_ASKS: readonly AgentPendingApproval[] = [];

interface WaitingBanner {
  readonly waiting: string;
  readonly asks: string;
  readonly answering: HeldAnswer | undefined;
  readonly note: string | undefined;
  readonly command: string | undefined;
  readonly offer: HeldOffer;
  readonly toolAlways: string | undefined;
  readonly onAnswer: HeldCall["onAnswer"];
}

interface Waiting {
  readonly words: string;
  readonly count: number;
  readonly asks: string;
  readonly callId: string | undefined;
}

export interface AgentApprovals {
  readonly heldCall: (callId: string) => HeldCall | undefined;
  readonly waiting: Waiting | undefined;
  readonly banner: WaitingBanner | undefined;
  readonly messageSent: (taken: Promise<boolean>) => void;
}

const OFFER_OF_ALWAYS = {
  [ALWAYS_ALLOW.NONE]: HELD_OFFER.ONCE,
  [ALWAYS_ALLOW.AGENT]: HELD_OFFER.ONCE_OR_ALWAYS,
  [ALWAYS_ALLOW.SENDERS]: HELD_OFFER.ONCE_OR_SENDERS,
} as const satisfies Record<AlwaysAllow, HeldOffer>;

function offerOf(ask: Held): HeldOffer {
  return OFFER_OF_ALWAYS[alwaysAllowOf(ask.approval)];
}

function commandOf(ask: Held): string | undefined {
  const prefix = ask.approval.commandPrefix;

  return prefix === undefined ? undefined : allowedCommandWords(prefix);
}

function answeredAsk(ask: Held, answered: AgentApprovalAnswerView): Held {
  if ("approval" in answered) {
    return { ...ask, answering: undefined, settled: SETTLED_WORD[answered.approval.status] };
  }

  if ("approvalStatus" in answered && answered.approvalStatus !== undefined) {
    return { ...ask, answering: undefined, settled: SETTLED_WORD[answered.approvalStatus] };
  }

  return {
    ...ask,
    answering: undefined,
    settled: undefined,
    error: answerFailedOf(answered.failure).words,
  };
}

function heldCallOf(ask: Held, answer: HeldCall["onAnswer"]): HeldCall {
  return {
    words: ask.settled ?? HELD_WORDS.WAITING,
    waiting: ask.settled === undefined,
    about: heldAbout(ask.approval),
    answering: ask.answering,
    note: ask.error,
    command: commandOf(ask),
    offer: offerOf(ask),
    toolAlways: toolAlwaysWords(ask.approval),
    onAnswer: answer,
  };
}

export function useAgentApprovals(
  agent: FollowedAgent | undefined,
  agentId: string,
  drawn: ReadonlySet<string>,
): AgentApprovals {
  const acts = useHostActs();
  const write = useWrite();
  const pending = agent?.pendingApprovals ?? NO_ASKS;
  const running = agent?.status === AGENT_STATUS.RUNNING;

  const [state, setState] = useState<{
    readonly agentId: string;
    readonly held: ReadonlyMap<string, Held>;
  }>(() => ({ agentId, held: heldWith(new Map(), pending, running) }));

  const fresh = state.agentId === agentId ? state : { agentId, held: new Map<string, Held>() };
  const built = heldWith(fresh.held, pending, running);
  const kept = fresh === state && sameHeld(built, state.held);
  const held = kept ? state.held : built;

  if (!kept) setState({ agentId, held });
  const latest = useRef({ pending, running });
  useEffect(() => {
    latest.current = { pending, running };
  }, [pending, running]);

  const settle = useCallback(
    (forAgent: string, id: string, change: (ask: Held) => Held) =>
      setState((was) => {
        const ask = was.held.get(id);

        if (was.agentId !== forAgent || ask === undefined) return was;

        return { ...was, held: new Map(was.held).set(id, change(ask)) };
      }),
    [],
  );

  const answer = useCallback(
    (approvalId: string, press: HeldAnswer, why?: string) => {
      settle(agentId, approvalId, (ask) => pressedAsk(ask, press));

      const request: typeof agentApprovalAnswerParamsSchema.Type = {
        agentId,
        approvalId,
        answer: press,
      };

      const said = why === undefined ? request : { ...request, message: why };
      write(
        () =>
          acts[ACT_KIND.AGENTS_ANSWER_APPROVAL](said).then((answered) => {
            settle(agentId, approvalId, (ask) => answeredAsk(ask, answered));

            return answered;
          }),
        {
          refused: (answered) =>
            "failure" in answered ? answerFailedOf(answered.failure).words : undefined,
          unanswered: answerFailedOf(AGENT_CALL_FAILURE.UNANSWERED).words,
          inPlace: (words) =>
            settle(agentId, approvalId, (ask) =>
              ask.answering !== undefined || ask.settled === undefined
                ? { ...ask, answering: undefined, settled: undefined, error: words }
                : ask,
            ),
          went: press === HELD_ANSWER.DENY ? BUZZ.WARNING : BUZZ.SUCCESS,
        },
      );
    },
    [acts, write, agentId, settle],
  );

  const messageSent = useCallback(
    (taken: Promise<boolean>) => {
      const waitingIds = latest.current.pending.map((each) => each.id);

      if (waitingIds.length === 0) return;

      const mark = (messaged: boolean) =>
        setState((was) => {
          if (was.agentId !== agentId) return was;
          const next = new Map(was.held);

          for (const id of waitingIds) {
            const ask = next.get(id);

            if (ask !== undefined) next.set(id, markedAsk(ask, messaged, latest.current.running));
          }

          return { ...was, held: next };
        });

      mark(true);
      taken.then((went) => {
        if (!went) mark(false);
      });
    },
    [agentId],
  );

  return useMemo(() => {
    const asks = [...held.values()].toSorted((a, b) => a.approval.askedAt - b.approval.askedAt);
    const waiting = asks.filter((ask) => ask.settled === undefined);

    const onRow = (ask: Held) =>
      ask.approval.subagentId === undefined && drawn.has(ask.approval.toolUseId);

    const newest = waiting.at(-1);
    const oldestDrawn = waiting.find(onRow);
    const oldest = waiting.find((ask) => !onRow(ask));

    const byCall = new Map(
      asks.flatMap((ask) =>
        ask.approval.subagentId === undefined ? [[ask.approval.toolUseId, ask] as const] : [],
      ),
    );

    return {
      heldCall: (callId) => {
        const ask = byCall.get(callId);

        return ask === undefined
          ? undefined
          : heldCallOf(ask, (press, why) => answer(ask.approval.id, press, why));
      },
      waiting:
        newest === undefined
          ? undefined
          : {
              words: waitingOnYouWords(waiting.length),
              count: waiting.length,
              asks: newest.approval.title,
              callId: oldestDrawn?.approval.toolUseId,
            },
      banner:
        oldest === undefined
          ? undefined
          : {
              waiting: waitingOnYouWords(waiting.length),
              asks: oldest.approval.title,
              answering: oldest.answering,
              note: oldest.error,
              command: commandOf(oldest),
              offer: offerOf(oldest),
              toolAlways: toolAlwaysWords(oldest.approval),
              onAnswer: (press, why) => answer(oldest.approval.id, press, why),
            },
      messageSent,
    };
  }, [held, drawn, answer, messageSent]);
}
