import type { ConfirmAct } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useState } from "react";

export const ANSWER_ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

export interface ConfirmMutation<Answer> {
  readonly isPending: boolean;
  readonly data: Answer | undefined;
  readonly error: Error | null;
  readonly reset: () => void;
}

interface ConfirmAnswered<Answer> {
  readonly answered: (answer: Answer) => ActionResult;
}

export type ConfirmSend<Answer, Sent> = {
  readonly send: () => Promise<Sent> | Promise<void>;
  readonly failed?: ((error: Error) => ActionResult) | undefined;
  readonly refusedFirst?: (() => ActionResult | undefined) | undefined;
} & ([Answer] extends [ActionResult] ? Partial<ConfirmAnswered<Answer>> : ConfirmAnswered<Answer>);

export function refusedWith(refused: Error): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason: refused.message };
}

function answerOf<Answer, Sent>(act: ConfirmSend<Answer, Sent>, data: Answer): ActionResult {
  if (act.answered !== undefined) return act.answered(data);

  // SAFETY: ConfirmSend leaves `answered` optional only where Answer is an ActionResult.
  return data as ActionResult;
}

export interface ConfirmAtOnce<Sent> {
  readonly answered: (sent: Sent | undefined) => ActionResult;
  readonly said?: ((refusal: ActionResult) => void) | undefined;
}

export function useConfirmAct<Answer, Sent>(
  mutation: ConfirmMutation<Answer>,
  act: ConfirmSend<Answer, Sent>,
  atOnce?: ConfirmAtOnce<Sent>,
): ConfirmAct {
  const [first, setFirst] = useState<ActionResult | undefined>(undefined);
  const { isPending, data, error, reset } = mutation;

  if (atOnce !== undefined) {
    return {
      run: () => {
        const refusal = act.refusedFirst?.();
        setFirst(refusal);

        if (refusal !== undefined) return Promise.resolve();

        const sent = async (): Promise<Sent | undefined> => (await act.send()) ?? undefined;

        void sent().then(
          (heard) => atOnce.said?.(atOnce.answered(heard)),
          (thrown: Error) => atOnce.said?.(act.failed?.(thrown) ?? refusedWith(thrown)),
        );

        return Promise.resolve();
      },
      busy: false,
      refused: first,
      reset: () => setFirst(undefined),
    };
  }

  const answer =
    error !== null ? act.failed?.(error) : data === undefined ? undefined : answerOf(act, data);

  return {
    run: () => {
      const refusal = act.refusedFirst?.();
      setFirst(refusal);

      return refusal === undefined ? act.send().then(() => undefined) : Promise.resolve();
    },
    busy: isPending,
    refused: isPending ? undefined : (first ?? answer),
    reset: () => {
      setFirst(undefined);
      reset();
    },
  };
}
