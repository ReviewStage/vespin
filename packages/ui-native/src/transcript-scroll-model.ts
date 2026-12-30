export const ANCHOR_REACH = 48;

export const SCROLL_INTENT = {
  FOLLOW_END: "follow-end",
  HOLD_ROW: "hold-row",
  REVEAL: "reveal",
  DRAGGED: "dragged",
  FREE: "free",
} as const;

export type ScrollIntent =
  | { readonly kind: typeof SCROLL_INTENT.FOLLOW_END }
  | {
      readonly kind: typeof SCROLL_INTENT.HOLD_ROW;
      readonly key: string;
      readonly at: number | undefined;
    }
  | {
      readonly kind: typeof SCROLL_INTENT.REVEAL;
      readonly key: string;
      readonly beforeNewest: boolean;
    }
  | { readonly kind: typeof SCROLL_INTENT.DRAGGED }
  | { readonly kind: typeof SCROLL_INTENT.FREE };

export const SCROLL_EVENT = {
  TO_LATEST: "to-latest",
  ROW_HELD: "row-held",
  HOLD_ENDED: "hold-ended",
  ROW_REVEALED: "row-revealed",
  READER_DRAGGED: "reader-dragged",
  READER_LET_GO: "reader-let-go",
  SETTLED: "settled",
  ROWS_CHANGED: "rows-changed",
} as const;

export type ScrollEvent =
  | { readonly kind: typeof SCROLL_EVENT.TO_LATEST }
  | {
      readonly kind: typeof SCROLL_EVENT.ROW_HELD;
      readonly key: string;
      readonly at: number | undefined;
    }
  | { readonly kind: typeof SCROLL_EVENT.HOLD_ENDED; readonly key: string }
  | {
      readonly kind: typeof SCROLL_EVENT.ROW_REVEALED;
      readonly key: string;
      readonly beforeNewest: boolean;
      readonly wholeAtEnd: boolean;
    }
  | { readonly kind: typeof SCROLL_EVENT.READER_DRAGGED }
  | {
      readonly kind: typeof SCROLL_EVENT.READER_LET_GO;
      readonly fromEnd: number;
      readonly coasting: boolean;
    }
  | { readonly kind: typeof SCROLL_EVENT.SETTLED; readonly fromEnd: number }
  | { readonly kind: typeof SCROLL_EVENT.ROWS_CHANGED; readonly keys: readonly string[] };

const FOLLOW_END: ScrollIntent = { kind: SCROLL_INTENT.FOLLOW_END };
const DRAGGED: ScrollIntent = { kind: SCROLL_INTENT.DRAGGED };
const FREE: ScrollIntent = { kind: SCROLL_INTENT.FREE };

export function openedIntent(atEnd: boolean): ScrollIntent {
  return atEnd ? FOLLOW_END : FREE;
}

function settledIntent(intent: ScrollIntent, fromEnd: number): ScrollIntent {
  const atEnd = fromEnd < ANCHOR_REACH;

  switch (intent.kind) {
    case SCROLL_INTENT.HOLD_ROW:
    case SCROLL_INTENT.DRAGGED:
      return intent;
    case SCROLL_INTENT.REVEAL:
      return atEnd && !intent.beforeNewest ? FOLLOW_END : intent;
    case SCROLL_INTENT.FOLLOW_END:
    case SCROLL_INTENT.FREE:
      return openedIntent(atEnd);
  }
}

function letGoIntent(intent: ScrollIntent, fromEnd: number, coasting: boolean): ScrollIntent {
  const released = intent.kind === SCROLL_INTENT.DRAGGED ? FREE : intent;

  return coasting ? released : settledIntent(released, fromEnd);
}

export function nextIntent(intent: ScrollIntent, event: ScrollEvent): ScrollIntent {
  switch (event.kind) {
    case SCROLL_EVENT.TO_LATEST:
      return FOLLOW_END;
    case SCROLL_EVENT.ROW_HELD:
      return { kind: SCROLL_INTENT.HOLD_ROW, key: event.key, at: event.at };
    case SCROLL_EVENT.HOLD_ENDED:
      return intent.kind === SCROLL_INTENT.HOLD_ROW && intent.key === event.key
        ? FOLLOW_END
        : intent;
    case SCROLL_EVENT.ROW_REVEALED:
      return event.wholeAtEnd
        ? FOLLOW_END
        : { kind: SCROLL_INTENT.REVEAL, key: event.key, beforeNewest: event.beforeNewest };
    case SCROLL_EVENT.READER_DRAGGED:
      return DRAGGED;
    case SCROLL_EVENT.READER_LET_GO:
      return letGoIntent(intent, event.fromEnd, event.coasting);
    case SCROLL_EVENT.SETTLED:
      return settledIntent(intent, event.fromEnd);
    case SCROLL_EVENT.ROWS_CHANGED:
      return "key" in intent && !event.keys.includes(intent.key) ? FREE : intent;
  }
}

export function dockPinsEnd(
  content: { readonly was: number; readonly now: number },
  view: { readonly height: number; readonly fromEnd: number },
): boolean {
  const filled = content.was > view.height;

  return filled && content.now > content.was && view.fromEnd < ANCHOR_REACH;
}

export function rowInView(
  row: { readonly bottom: number; readonly end: number },
  view: { readonly height: number; readonly foot: number },
  scrolledTo: number | undefined,
  reach: number,
): boolean {
  const clear = view.height - view.foot;
  const below = scrolledTo === undefined ? clear - (row.end - row.bottom) : row.bottom - scrolledTo;

  return below > reach && below < clear + reach;
}

export function rowBelowView(
  row: { readonly top: number },
  view: { readonly height: number; readonly foot: number },
  scrolledTo: number,
): boolean {
  return row.top - scrolledTo >= view.height - view.foot;
}

interface DockedInset {
  readonly top: number;
  readonly bottom: number;
}

export function dockedInset(
  top: number,
  foot: { readonly dock: number; readonly safeArea: number; readonly keyboard: number },
): DockedInset {
  return { top, bottom: foot.dock + Math.max(foot.safeArea, foot.keyboard) };
}

export function offsetShowing(
  field: { readonly top: number; readonly bottom: number },
  view: { readonly top: number; readonly bottom: number },
  offset: number,
  gap: number,
  least = 0,
): number | undefined {
  const under = field.bottom + gap - view.bottom;
  const over = view.top - (field.top - gap);

  if (over > 0) return Math.max(least, offset - over);

  return under > 0 ? offset + Math.min(under, -over) : undefined;
}
