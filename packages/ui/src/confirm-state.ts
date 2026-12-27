import { useCallback, useInsertionEffect, useMemo, useRef, useState } from "react";
import { useKeptShownWhile } from "./components/kept-pane/kept-pane.js";
import type { ReportedFailure } from "./reported-failure.js";

export const CONFIRM_STAGE = {
  RESTING: "resting",
  ASKING: "asking",
  ACTING: "acting",
} as const;

export type ConfirmStage = (typeof CONFIRM_STAGE)[keyof typeof CONFIRM_STAGE];

export interface ConfirmSurroundings {
  subject?: boolean;
  surfaceOpen?: boolean;
  subjectKey?: string | undefined;
  askedFromStart?: boolean | undefined;
}

function confirmStage(
  held: ConfirmStage,
  { subject, surfaceOpen }: { subject: boolean; surfaceOpen: boolean },
): ConfirmStage {
  if (held === CONFIRM_STAGE.ACTING) return held;

  if (!subject || !surfaceOpen) return CONFIRM_STAGE.RESTING;

  return held;
}

export function confirmAsked(stage: ConfirmStage): boolean {
  return stage !== CONFIRM_STAGE.RESTING;
}

export function confirmWithdrawable(stage: ConfirmStage): boolean {
  return stage === CONFIRM_STAGE.ASKING;
}

export interface ConfirmRejection {
  readonly words: string;
  readonly failure: ReportedFailure;
}

const ACCEPTED = "accepted";

type ConfirmAnswer =
  | { readonly status: typeof ACCEPTED }
  | { readonly status: "rejected" | "unsupported"; readonly reason: string };

export type ConfirmFailure = (refused: ConfirmAnswer) => ReportedFailure;

export interface ConfirmAct {
  readonly run: () => Promise<void>;
  readonly busy: boolean;
  readonly refused: ConfirmAnswer | undefined;
  readonly reset: () => void;
}

export function neverBusyAct(act: () => void): ConfirmAct {
  return {
    run: () => {
      act();

      return Promise.resolve();
    },
    busy: false,
    refused: undefined,
    reset: () => undefined,
  };
}

export interface HeldConfirm {
  stage: ConfirmStage;
  standing: boolean;
  rejection: ConfirmRejection | undefined;
  busy: boolean;
  ask: () => void;
  keep: () => void;
  run: () => void;
  clear: () => void;
  forget: () => void;
}

export function useConfirm(
  act: ConfirmAct,
  failure: ConfirmFailure,
  { subject = true, surfaceOpen = true, subjectKey, askedFromStart }: ConfirmSurroundings = {},
): HeldConfirm {
  const [held, setHeld] = useState<ConfirmStage>(
    askedFromStart ? CONFIRM_STAGE.ASKING : CONFIRM_STAGE.RESTING,
  );

  const [heldKey, setHeldKey] = useState(subjectKey);
  const [answered, setAnswered] = useState(false);
  const [ran, setRan] = useState(false);
  const newestRan = useRef(ran);

  if (heldKey !== subjectKey) {
    setHeldKey(subjectKey);
    setHeld(CONFIRM_STAGE.RESTING);
    setAnswered(false);
    setRan(false);
  }

  if (held === CONFIRM_STAGE.ACTING && answered && !act.busy) {
    setHeld(CONFIRM_STAGE.RESTING);
    setAnswered(false);
  }

  const onScreen = useKeptShownWhile(held !== CONFIRM_STAGE.RESTING || ran);
  const onSurface = subject && surfaceOpen && onScreen;
  const stage = confirmStage(held, { subject, surfaceOpen: onSurface });

  if (stage !== held) setHeld(stage);
  const standing = useRef(stage);
  const newestAct = useRef(act);

  useInsertionEffect(() => {
    newestRan.current = ran;
    standing.current = stage;
    newestAct.current = act;
  });

  const keep = useCallback(() => {
    if (!confirmWithdrawable(standing.current)) return;
    setHeld(CONFIRM_STAGE.RESTING);
  }, []);

  const letGo = useCallback(() => {
    if (newestRan.current) newestAct.current.reset();
    setRan(false);
  }, []);

  const forget = useCallback(() => setRan(false), []);

  const ask = useCallback(() => {
    letGo();
    setHeld(CONFIRM_STAGE.ASKING);
  }, [letGo]);

  const run = useCallback(() => {
    setRan(true);
    setHeld(CONFIRM_STAGE.ACTING);
    setAnswered(false);
    void newestAct.current
      .run()
      .catch(() => undefined)
      .finally(() => setAnswered(true));
  }, []);

  const newestFailure = useRef(failure);
  newestFailure.current = failure;
  const refused = stage === CONFIRM_STAGE.ACTING || !ran ? undefined : act.refused;

  const rejection = useMemo(
    () =>
      refused === undefined || refused.status === ACCEPTED
        ? undefined
        : { words: refused.reason, failure: newestFailure.current(refused) },
    [refused],
  );

  return useMemo(
    () => ({
      stage,
      standing: onSurface,
      rejection,
      busy: stage === CONFIRM_STAGE.ACTING,
      ask,
      keep,
      clear: letGo,
      forget,
      run,
    }),
    [stage, onSurface, rejection, ask, keep, letGo, forget, run],
  );
}
