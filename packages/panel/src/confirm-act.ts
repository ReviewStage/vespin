/**
 * confirm-act.ts -- the act a question confirms, read from the caller's mutation, as `@repo/ui`'s `useConfirmDialog` takes it.
 *
 * The surface holding a question holds the act's `useMutation` itself, built
 * from the options its family hands or one of its own, and reads it here:
 * the act is out while the mutation is pending, and its newest answer says
 * whether it was refused. How it is sent is the caller's (`send`), the
 * mutation's `mutateAsync` with whatever the answer is heard by, so a tap on
 * the answer runs once per answer rather than on every draw. A refusal is
 * the mutation's answer read as one (`answered`), or its error where the act
 * refuses by failing (`failed`, as `actMutation`'s acts do). A refusal the
 * question says before anything is sent, a field left empty say, is held
 * here beside the mutation's, until the next answer or until it is let go.
 *
 * An act the host draws at once as a pool write, taken back where the
 * service refuses it, may close its question as it is pressed (`atOnce`):
 * the send goes on apart from the question, which stands busy on none, and
 * a refusal, the row already back, is said where `atOnce` says it, a toast,
 * since the question that asked has gone. Until that send settles, the
 * question reads it as gone even where what said so has gone with the
 * write, a row and the workspace read off it.
 */

import type { ConfirmAct } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useState } from "react";

/** The answer of an act whose answer only says it was carried. */
export const ANSWER_ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** What a question reads of its act's mutation (`useMutation`'s result). */
export interface ConfirmMutation<Answer> {
  readonly isPending: boolean;
  readonly data: Answer | undefined;
  readonly error: Error | null;
  readonly reset: () => void;
}

/** How a question's act is sent through its mutation, and its answer read as the act's own. */
export interface ConfirmSend<Answer, Sent> {
  readonly send: () => Promise<Sent> | Promise<void>;
  readonly answered: (answer: Answer) => ActionResult;
  /** The refusal a failed send stands for, where the act refuses by failing; none draws no refusal for it. */
  readonly failed?: ((error: Error) => ActionResult) | undefined;
  /** Why the act is refused before anything is sent, where it is; none sends it. */
  readonly refusedFirst?: (() => ActionResult | undefined) | undefined;
}

/**
 * What a refused act answers in the dialog that asked: its refusal's own
 * words, which main makes `WORKSPACE_NOT_PERMITTED_REFUSAL` where the
 * account's role is why, and the act's own sentence otherwise.
 */
export function refusedWith(refused: Error): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason: refused.message };
}

/** An answer that is already the act's own. */
export function sameAnswer(answer: ActionResult): ActionResult {
  return answer;
}

/** How a question whose act is drawn at once goes as it is pressed: whether it is, its send's answer read as the act's, and where a refusal is said once the question has gone. */
export interface ConfirmAtOnce<Sent> {
  readonly on: boolean;
  readonly answered: (sent: Sent | undefined) => ActionResult;
  readonly said: (refusal: ActionResult) => void;
}

/**
 * The act `mutation` stands for, sent and read as `act` says; where
 * `atOnce` is on, sent apart from the question as it is pressed, its
 * question going at once and a refusal said through `atOnce`.
 */
export function useConfirmAct<Answer, Sent>(
  mutation: ConfirmMutation<Answer>,
  act: ConfirmSend<Answer, Sent>,
  atOnce?: ConfirmAtOnce<Sent>,
): ConfirmAct {
  const [first, setFirst] = useState<ActionResult | undefined>(undefined);
  // The sends gone at once still out. Note that while one is, the question reads none of the mutation's state, because the write drawn may take with it what said it goes at once (its row, and the workspace read off it).
  const [outAtOnce, setOutAtOnce] = useState(0);
  const { isPending, data, error, reset } = mutation;

  const answer =
    error !== null ? act.failed?.(error) : data === undefined ? undefined : act.answered(data);

  if (atOnce?.on === true) {
    return {
      run: () => {
        const refusal = act.refusedFirst?.();
        setFirst(refusal);

        if (refusal !== undefined) return Promise.resolve();

        // Note that the send is heard apart from the question, which has gone by the time it answers.
        const sent = async (): Promise<Sent | undefined> => (await act.send()) ?? undefined;
        setOutAtOnce((out) => out + 1);

        void sent()
          .then(
            (heard) => atOnce.said(atOnce.answered(heard)),
            (thrown: Error) => atOnce.said(act.failed?.(thrown) ?? refusedWith(thrown)),
          )
          .finally(() => setOutAtOnce((out) => out - 1));

        return Promise.resolve();
      },
      busy: false,
      refused: first,
      reset: () => setFirst(undefined),
    };
  }

  const settledAtOnce = outAtOnce === 0;

  return {
    run: () => {
      const refusal = act.refusedFirst?.();
      setFirst(refusal);

      return refusal === undefined ? act.send().then(() => undefined) : Promise.resolve();
    },
    busy: settledAtOnce && isPending,
    refused: !settledAtOnce ? first : isPending ? undefined : (first ?? answer),
    reset: () => {
      setFirst(undefined);
      reset();
    },
  };
}
