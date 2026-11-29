/**
 * use-agent-approvals.ts -- the calls an agent holds for the member's answer, as its page draws and answers them: each held call's row, how many wait and the oldest drawn one, the banner over the composer for one no row draws, and a message's denial of those waiting.
 *
 * The asks are held as the panel's tab holds them, by the shared model
 * (`@repo/features/agent-approval-model`): each the agent's row carries
 * waiting (`pendingApprovals`) is taken in as the page first sees it, an
 * answer goes to the service through the host (`ACT_KIND.AGENTS_ANSWER_APPROVAL`),
 * the row saying how it came out, "Allowed" or "Denied", in the press's own
 * frame, and waiting again with why where the answer did not go; one that stops waiting with no answer of this
 * page's says it was denied by a message sent meanwhile, answered elsewhere,
 * or expired. The page offers the panel's answers, Allow, Always allow, which
 * names the command it keeps for every agent where the harness proposed one,
 * and Deny, once: on the call's own row, or, for a call no row draws, such as a
 * subagent's, in the banner over the composer, as the panel draws such a
 * call as a row of its own.
 */

import {
  answerFailedOf,
  HELD_WORDS,
  type HeldAsk,
  heldAbout,
  heldWith,
  markedAsk,
  pressedAsk,
  SETTLED_WORD,
  sameHeld,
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
import { BUZZ, type HeldAnswer, type HeldCall } from "@repo/ui-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

/** One ask as the page holds it, its failure in words. */
type Held = HeldAsk<HeldAnswer, string>;

/** No asks, held as one value so an agent that holds none reads the same each time. */
const NO_ASKS: readonly AgentPendingApproval[] = [];

/** The banner over the composer while a call no row draws waits: how many wait, what the oldest such asks, and its answer's press. */
interface WaitingBanner {
  readonly waiting: string;
  readonly asks: string;
  readonly answering: HeldAnswer | undefined;
  readonly note: string | undefined;
  readonly command: string | undefined;
  readonly onAnswer: HeldCall["onAnswer"];
}

/** How many calls wait on the member, and the oldest whose row the transcript draws, which the composer's denial line scrolls to. */
interface Waiting {
  /** As the panel's working line says it: "Waiting on you · 1 approval". */
  readonly words: string;
  /** How many calls wait, which the composer's Approval capsule counts. */
  readonly count: number;
  /** What the newest call waiting asks, as the agent's CLI put it, which VoiceOver hears with the words, so each call that starts waiting is told as it comes. */
  readonly asks: string;
  readonly callId: string | undefined;
}

/** The agent's held calls as its page draws them. */
export interface AgentApprovals {
  /** The ask the agent holds the call `callId` for, as its row draws it; none where it holds none. */
  readonly heldCall: (callId: string) => HeldCall | undefined;
  /** How many calls wait; none while none does. */
  readonly waiting: Waiting | undefined;
  /** The banner over the composer for a call no row draws; none while no such call waits. */
  readonly banner: WaitingBanner | undefined;
  /** Says a message went while calls waited, which the service denies them with once it takes it; one not taken takes that back. */
  readonly messageSent: (taken: Promise<boolean>) => void;
}

/** The command Always allow keeps for every agent, as it reads; none where the harness proposed none. */
function commandOf(ask: Held): string | undefined {
  const prefix = ask.approval.commandPrefix;

  return prefix === undefined ? undefined : allowedCommandWords(prefix);
}

/** An ask once its answer came back: settled as the answer says, or offered again with why it did not go. */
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

/** A held ask as its row draws it, answered through `answer`. */
function heldCallOf(ask: Held, answer: HeldCall["onAnswer"]): HeldCall {
  return {
    words: ask.settled ?? HELD_WORDS.WAITING,
    waiting: ask.settled === undefined,
    about: heldAbout(ask.approval),
    answering: ask.answering,
    note: ask.error,
    command: commandOf(ask),
    onAnswer: answer,
  };
}

/**
 * The calls the agent holds for an answer, from its row as the task list
 * follows it, `drawn` naming the calls the transcript draws a row for. Note
 * that the asks are held per agent, from the first render that sees each,
 * so a page moved to another agent starts from none.
 */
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
  }>(() => ({ agentId, held: new Map() }));

  const fresh = state.agentId === agentId ? state : { agentId, held: new Map<string, Held>() };
  const read = heldWith(fresh.held, pending, running);
  const same = fresh === state && sameHeld(read, state.held);

  if (!same) setState({ agentId, held: read });
  // Note that the asks are the ones held while they read the same, so what is read of them moves only as they do.
  const held = same ? state.held : read;
  // What the agent's row says now, which a message's mark reads as it goes.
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
      // Note that the row says how it came out as it is pressed, since the service settles an ask as its first answer says, and takes that back where the answer did not go.
      settle(agentId, approvalId, (ask) => pressedAsk(ask, press));

      const request: typeof agentApprovalAnswerParamsSchema.Type = {
        agentId,
        approvalId,
        answer: press,
      };

      // Note that a denial carries why only where the reader said, as the panel's note sends nothing when left empty.
      const said = why === undefined ? request : { ...request, message: why };
      // Note that an answer refused says why under the call it answered, rather than in the notice, the call waiting again. One refused because another reader settled the call first still buzzes as a refusal, since this press did not land, but its row reads settled as the service says rather than failed.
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
          went: BUZZ.SUCCESS,
        },
      );
    },
    [acts, write, agentId, settle],
  );

  // Note that the asks are marked as the message goes, since the service may take them off before it answers, and a message not taken takes the mark back.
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

  // Note that a call's answer is read by the rows, which draw again as it moves, so it moves with the asks held alone, never with the rows drawn, which move as the transcript does.
  const heldCall = useMemo(() => {
    const byCall = new Map(
      [...held.values()].flatMap((ask) =>
        ask.approval.subagentId === undefined ? [[ask.approval.toolUseId, ask] as const] : [],
      ),
    );

    return (callId: string) => {
      const ask = byCall.get(callId);

      return ask === undefined
        ? undefined
        : heldCallOf(ask, (press, why) => answer(ask.approval.id, press, why));
    };
  }, [held, answer]);

  return useMemo(() => {
    const asks = [...held.values()].toSorted((a, b) => a.approval.askedAt - b.approval.askedAt);
    const waiting = asks.filter((ask) => ask.settled === undefined);

    // Note that a subagent's call is not among the transcript's rows, nor is one on a page not yet read, so the banner alone answers it.
    const onRow = (ask: Held) =>
      ask.approval.subagentId === undefined && drawn.has(ask.approval.toolUseId);

    const newest = waiting.at(-1);
    const oldestDrawn = waiting.find(onRow);
    const oldest = waiting.find((ask) => !onRow(ask));

    return {
      heldCall,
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
              onAnswer: (press, why) => answer(oldest.approval.id, press, why),
            },
      messageSent,
    };
  }, [held, drawn, answer, messageSent, heldCall]);
}
