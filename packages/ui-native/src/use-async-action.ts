import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const ASYNC_ACTION_STAGE = {
  IDLE: "idle",
  RUNNING: "running",
  REFUSED: "refused",
} as const;

export type AsyncActionStage = (typeof ASYNC_ACTION_STAGE)[keyof typeof ASYNC_ACTION_STAGE];

export type AsyncActionState<Refusal> =
  | { readonly stage: typeof ASYNC_ACTION_STAGE.IDLE }
  | { readonly stage: typeof ASYNC_ACTION_STAGE.RUNNING }
  | { readonly stage: typeof ASYNC_ACTION_STAGE.REFUSED; readonly refusal: Refusal };

export type AsyncActionAct<Refusal> = () => PromiseLike<Refusal | undefined | void> | void;

export interface AsyncAction<Refusal> {
  readonly state: AsyncActionState<Refusal>;
  readonly running: boolean;
  readonly refusal: Refusal | undefined;
  readonly run: (act: AsyncActionAct<Refusal>) => Promise<boolean>;
  readonly refuse: (refusal: Refusal) => void;
  readonly clear: () => void;
}

const IDLE = { stage: ASYNC_ACTION_STAGE.IDLE } as const;
const RUNNING = { stage: ASYNC_ACTION_STAGE.RUNNING } as const;

export function rejectionWords(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function useAsyncAction<Refusal = string>(
  unanswered: (cause: unknown) => Refusal,
): AsyncAction<Refusal> {
  const [state, setState] = useState<AsyncActionState<Refusal>>(IDLE);
  const out = useRef(false);
  const newestUnanswered = useRef(unanswered);
  useEffect(() => {
    newestUnanswered.current = unanswered;
  }, [unanswered]);

  const run = useCallback((act: AsyncActionAct<Refusal>): Promise<boolean> => {
    if (out.current) return Promise.resolve(false);
    let started: ReturnType<AsyncActionAct<Refusal>>;

    try {
      started = act();
    } catch (thrown) {
      started = Promise.reject(thrown);
    }

    if (started === undefined) {
      setState(IDLE);

      return Promise.resolve(true);
    }

    out.current = true;
    setState(RUNNING);

    const settle = (refusal: Refusal | undefined): boolean => {
      out.current = false;
      setState(refusal === undefined ? IDLE : { stage: ASYNC_ACTION_STAGE.REFUSED, refusal });

      return refusal === undefined;
    };

    return Promise.resolve(started).then(
      (refusal) => settle(refusal ?? undefined),
      (cause: unknown) => settle(newestUnanswered.current(cause)),
    );
  }, []);

  const refuse = useCallback((refusal: Refusal) => {
    if (out.current) return;
    setState({ stage: ASYNC_ACTION_STAGE.REFUSED, refusal });
  }, []);

  const clear = useCallback(() => {
    if (out.current) return;
    setState(IDLE);
  }, []);

  return useMemo(
    () => ({
      state,
      running: state.stage === ASYNC_ACTION_STAGE.RUNNING,
      refusal: state.stage === ASYNC_ACTION_STAGE.REFUSED ? state.refusal : undefined,
      run,
      refuse,
      clear,
    }),
    [state, run, refuse, clear],
  );
}
