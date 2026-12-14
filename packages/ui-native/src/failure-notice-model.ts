export const NOTICE_KIND = {
  REFUSED: "refused",
  OFFLINE: "offline",
  DONE: "done",
} as const;

export type NoticeKind = (typeof NOTICE_KIND)[keyof typeof NOTICE_KIND];

export interface NoticeAsk {
  readonly kind: NoticeKind;
  readonly words: string;
  readonly retry?: (() => void) | undefined;
  readonly undo?: (() => void) | undefined;
  readonly column?: string | undefined;
}

export interface ShownNotice extends NoticeAsk {
  readonly serial: number;
  readonly asked: NoticeAsk;
}

export interface NoticeState {
  readonly shown: ShownNotice | undefined;
  readonly serial: number;
  readonly offlineSaid: boolean;
}

const TRY_AGAIN_SENTENCE = /\s+Try again\.$/;

export const NO_NOTICE: NoticeState = { shown: undefined, serial: 0, offlineSaid: false };

export function noticeAsked(state: NoticeState, asked: NoticeAsk): NoticeState {
  if (asked.kind === NOTICE_KIND.OFFLINE && state.offlineSaid) return state;
  const serial = state.serial + 1;

  const words =
    asked.retry === undefined ? asked.words : asked.words.replace(TRY_AGAIN_SENTENCE, "");

  return {
    shown: { ...asked, words, serial, asked },
    serial,
    offlineSaid: state.offlineSaid || asked.kind === NOTICE_KIND.OFFLINE,
  };
}

export function noticeOnline(state: NoticeState): NoticeState {
  if (!state.offlineSaid) return state;
  const shown = state.shown?.kind === NOTICE_KIND.OFFLINE ? undefined : state.shown;

  return { ...state, shown, offlineSaid: false };
}

export function noticeGone(state: NoticeState, serial: number): NoticeState {
  return state.shown?.serial === serial ? { ...state, shown: undefined } : state;
}

export function noticeWithdrawn(state: NoticeState, asked: NoticeAsk): NoticeState {
  return state.shown?.asked === asked ? { ...state, shown: undefined } : state;
}

export function noticeCleared(state: NoticeState): NoticeState {
  return { shown: undefined, serial: state.serial, offlineSaid: false };
}

export interface NoticeFloorInput {
  readonly windowBottom: number;
  readonly keyboard: number;
  readonly tabs: number;
  readonly dock: number;
  readonly gap: number;
}

export function noticeBottom({
  windowBottom,
  keyboard,
  tabs,
  dock,
  gap,
}: NoticeFloorInput): number {
  if (dock > 0) return dock + gap;

  return Math.max(windowBottom + tabs, keyboard) + gap;
}
