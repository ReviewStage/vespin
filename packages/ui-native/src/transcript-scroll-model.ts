export const ANCHOR_REACH = 48;

export const SCROLL_INTENT = {
  FOLLOW_END: "follow-end",
  HOLD_ROW: "hold-row",
  REVEAL: "reveal",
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
  | { readonly kind: typeof SCROLL_INTENT.FREE };

export const SCROLL_EVENT = {
  TO_LATEST: "to-latest",
  ROW_HELD: "row-held",
  ROW_REVEALED: "row-revealed",
  READER_SCROLLED: "reader-scrolled",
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
  | {
      readonly kind: typeof SCROLL_EVENT.ROW_REVEALED;
      readonly key: string;
      readonly beforeNewest: boolean;
      readonly wholeAtEnd: boolean;
    }
  | { readonly kind: typeof SCROLL_EVENT.READER_SCROLLED }
  | { readonly kind: typeof SCROLL_EVENT.SETTLED; readonly fromEnd: number }
  | { readonly kind: typeof SCROLL_EVENT.ROWS_CHANGED; readonly keys: readonly string[] };

const FOLLOW_END: ScrollIntent = { kind: SCROLL_INTENT.FOLLOW_END };
const FREE: ScrollIntent = { kind: SCROLL_INTENT.FREE };

export function openedIntent(atEnd: boolean): ScrollIntent {
  return atEnd ? FOLLOW_END : FREE;
}

function settledIntent(intent: ScrollIntent, fromEnd: number): ScrollIntent {
  const atEnd = fromEnd < ANCHOR_REACH;

  switch (intent.kind) {
    case SCROLL_INTENT.HOLD_ROW:
      return intent;
    case SCROLL_INTENT.REVEAL:
      return atEnd && !intent.beforeNewest ? FOLLOW_END : intent;
    case SCROLL_INTENT.FOLLOW_END:
    case SCROLL_INTENT.FREE:
      return openedIntent(atEnd);
  }
}

export function nextIntent(intent: ScrollIntent, event: ScrollEvent): ScrollIntent {
  switch (event.kind) {
    case SCROLL_EVENT.TO_LATEST:
      return FOLLOW_END;
    case SCROLL_EVENT.ROW_HELD:
      return { kind: SCROLL_INTENT.HOLD_ROW, key: event.key, at: event.at };
    case SCROLL_EVENT.ROW_REVEALED:
      return event.wholeAtEnd
        ? FOLLOW_END
        : { kind: SCROLL_INTENT.REVEAL, key: event.key, beforeNewest: event.beforeNewest };
    case SCROLL_EVENT.READER_SCROLLED:
      return FREE;
    case SCROLL_EVENT.SETTLED:
      return settledIntent(intent, event.fromEnd);
    case SCROLL_EVENT.ROWS_CHANGED:
      return "key" in intent && !event.keys.includes(intent.key) ? FREE : intent;
  }
}
