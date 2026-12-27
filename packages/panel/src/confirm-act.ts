import type { FailureAbout, FailureSurface } from "@repo/features/shown-failure";
import { type DialogConfirm, useConfirmDialog } from "@repo/ui";
import type { ConfirmAct, ConfirmSurroundings } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { type Dispatch, type SetStateAction, useState } from "react";
import { confirmFailure } from "./failure-report.js";
import { useRefusalToast } from "./settings/instant-writes.js";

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

export interface ConfirmSent<Sent> {
  readonly send: () => Promise<Sent> | Promise<void>;
  readonly failed?: ((error: Error) => ActionResult) | undefined;
  readonly refusedFirst?: (() => ActionResult | undefined) | undefined;
}

export type ConfirmSend<Answer, Sent> = ConfirmSent<Sent> &
  ([Answer] extends [ActionResult] ? Partial<ConfirmAnswered<Answer>> : ConfirmAnswered<Answer>);

export function firstRefusal(answers: readonly ActionResult[]): ActionResult {
  return (
    answers.find((answer) => answer.status !== ACTION_RESULT_STATUS.ACCEPTED) ?? ANSWER_ACCEPTED
  );
}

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

function atOnceAct<Sent>(
  act: ConfirmSent<Sent>,
  atOnce: ConfirmAtOnce<Sent>,
  [first, setFirst]: [ActionResult | undefined, Dispatch<SetStateAction<ActionResult | undefined>>],
): ConfirmAct {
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

export function useConfirmAct<Answer, Sent>(
  mutation: ConfirmMutation<Answer>,
  act: ConfirmSend<Answer, Sent>,
  atOnce?: ConfirmAtOnce<Sent>,
): ConfirmAct {
  const held = useState<ActionResult | undefined>(undefined);
  const [first, setFirst] = held;
  const { isPending, data, error, reset } = mutation;

  if (atOnce !== undefined) return atOnceAct(act, atOnce, held);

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

export type ConfirmAtOnceFacts<Sent> = ConfirmSurroundings & {
  readonly surface: FailureSurface;
  readonly about?: FailureAbout | undefined;
} & ([Sent] extends [ActionResult]
    ? Partial<Pick<ConfirmAtOnce<Sent>, "answered">>
    : Pick<ConfirmAtOnce<Sent>, "answered">);

function acceptedUnlessSent<Sent>(sent: Sent | undefined): ActionResult {
  // SAFETY: ConfirmAtOnceFacts leaves `answered` optional only where Sent is an ActionResult.
  return (sent as ActionResult | undefined) ?? ANSWER_ACCEPTED;
}

export function useConfirmAtOnce<Sent>(
  act: ConfirmSent<Sent>,
  facts: ConfirmAtOnceFacts<Sent>,
): DialogConfirm {
  const { surface, about, answered } = facts;
  const held = useState<ActionResult | undefined>(undefined);
  const said = useRefusalToast(surface, about);
  const confirmAct = atOnceAct(act, { answered: answered ?? acceptedUnlessSent, said }, held);

  return useConfirmDialog(confirmAct, confirmFailure(surface, about), facts);
}
