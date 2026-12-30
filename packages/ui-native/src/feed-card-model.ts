import { rowsDrawn } from "@repo/features/new-above-model";
import {
  cardNewFrom,
  type NewLine,
  type NewLineMessage,
  newLineAt,
} from "@repo/features/new-line-model";
import { plainWords } from "@repo/features/plain-words";
import type { ShownHolds, ShownReply } from "@repo/features/shown-replies-model";

export const FEED_FOOT = { PRESS: "press", BOX: "box" } as const;

export type FeedFoot = (typeof FEED_FOOT)[keyof typeof FEED_FOOT];

export interface FeedFootStanding {
  readonly seen: boolean;
  readonly elsewhere: boolean;
}

export function feedFootOf(standing: FeedFootStanding): FeedFoot {
  return standing.seen && !standing.elsewhere ? FEED_FOOT.BOX : FEED_FOOT.PRESS;
}

interface KeyedRow {
  readonly key: string;
}

function landedAfter<Row extends KeyedRow>(kept: readonly Row[], next: readonly Row[]): Row[] {
  const rows = [...kept];
  const placed = new Set(kept.map((row) => row.key));

  next.forEach((row, at) => {
    if (placed.has(row.key)) return;
    const before = next[at - 1]?.key;
    rows.splice(rows.findIndex((each) => each.key === before) + 1, 0, row);
    placed.add(row.key);
  });

  return rows;
}

function rowsHoldingField<Row extends KeyedRow>(
  drawn: readonly Row[],
  next: readonly Row[],
  holding: string | undefined,
): readonly Row[] {
  if (holding === undefined || !drawn.some((row) => row.key === holding)) return next;
  const nextOf = new Map(next.map((row) => [row.key, row]));

  const kept = drawn.flatMap((row) => {
    const now = nextOf.get(row.key);

    if (now !== undefined) return [now];

    return row.key === holding ? [row] : [];
  });

  return landedAfter(kept, next);
}

export function feedRowsDrawn<Row extends KeyedRow>({
  holding,
  ...rows
}: Parameters<typeof rowsDrawn<Row>>[0] & {
  readonly holding: string | undefined;
}): readonly Row[] {
  return rowsHoldingField(rows.drawn, rowsDrawn(rows), holding);
}

export interface FeedCardSlice<Reply extends ShownReply> {
  readonly shown: readonly Reply[];
  readonly skipped: number;
  readonly newAboveRoot: boolean;
  readonly newAt: number | undefined;
}

export function feedCardSlice<Reply extends ShownReply>({
  key,
  ready,
  root,
  replies,
  lineOf,
  lineNow,
  openAskId,
  earlierOpen,
  holds,
}: {
  readonly key: string;
  readonly ready: boolean;
  readonly root: NewLineMessage | undefined;
  readonly replies: readonly Reply[];
  readonly lineOf: (reply: Reply) => NewLineMessage;
  readonly lineNow: NewLine;
  readonly openAskId?: string | undefined;
  readonly earlierOpen: boolean;
  readonly holds?: ShownHolds | undefined;
}): FeedCardSlice<Reply> {
  const lineReplies = replies.map(lineOf);
  const newFrom = cardNewFrom(root, lineReplies, lineNow);
  const from = newFrom ?? replies.length;
  const tail = replies.slice(Math.max(0, from - 1));

  const latest =
    holds === undefined
      ? tail
      : holds.shown(key, ready, tail, { count: tail.length, partial: true });

  const askedAt = openAskId === undefined ? -1 : replies.findIndex((each) => each.id === openAskId);

  const folded = Math.max(0, replies.length - latest.length);
  const askFloor = askedAt < 0 ? folded : askedAt;
  const skipped = earlierOpen ? 0 : Math.min(folded, askFloor);
  const shown = replies.slice(skipped);

  const newAt =
    newFrom === undefined || newFrom === 0 ? undefined : newLineAt(shown.map(lineOf), lineNow);

  return {
    shown,
    skipped,
    newAboveRoot: root !== undefined && newFrom === 0,
    newAt,
  };
}

const IMAGE_LINE = /^!\[[^\]]*\]\([^)]+\)$/u;

const INLINE_IMAGE = /!\[[^\]]*\]\([^)]+\)/u;

export function feedCardMessageHasMedia(message: {
  readonly words: string;
  readonly media?: readonly unknown[] | undefined;
  readonly wordPictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  readonly drawnMedia?: boolean | undefined;
}): boolean {
  return (
    (message.media !== undefined && message.media.length > 0) ||
    message.wordPictures !== undefined ||
    message.drawnMedia === true ||
    INLINE_IMAGE.test(message.words)
  );
}

export function feedCardMessageWords(words: string): string {
  return words
    .split(/\n{2,}/u)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .filter((line) => !IMAGE_LINE.test(line.trim()))
        .map((line) => plainWords(line))
        .filter((line) => line.length > 0)
        .join("\n"),
    )
    .filter((paragraph) => paragraph.length > 0)
    .join("\n\n");
}

const ROWS_STAY_MOUNTED = {
  maintainVisibleContentPosition: { minIndexForVisible: 0 },
} as const;

const PLACE_HELD = {
  maintainVisibleContentPosition: { disabled: false },
  overrideProps: ROWS_STAY_MOUNTED,
} as const;

const PLACE_FREE = {
  maintainVisibleContentPosition: { disabled: true },
  overrideProps: ROWS_STAY_MOUNTED,
} as const;

export function feedPlaceHeld(holds: boolean) {
  return holds ? PLACE_HELD : PLACE_FREE;
}

export const FEED_ROW = {
  HEAD: "head",
  ENTRY: "entry",
} as const;

interface FeedRowKind {
  readonly kind: (typeof FEED_ROW)[keyof typeof FEED_ROW];
}

export function feedCardHeld(held: boolean, bar: number) {
  const { maintainVisibleContentPosition, overrideProps } = feedPlaceHeld(held);

  return {
    maintainVisibleContentPosition: {
      ...maintainVisibleContentPosition,
      holds: ({ kind }: FeedRowKind, shown: number) => kind === FEED_ROW.ENTRY && shown > bar,
    },
    overrideProps,
  } as const;
}

export interface FeedPlace {
  readonly top: number;
  readonly bottom: number;
}

export function offsetClearOfKeyboard({
  row,
  offset,
  height,
  keyboard,
  gap,
}: {
  readonly row: FeedPlace;
  readonly offset: number;
  readonly height: number;
  readonly keyboard: number;
  readonly gap: number;
}): number | undefined {
  const covered = row.bottom + gap - (offset + height - keyboard);

  return keyboard <= 0 || covered <= 0 ? undefined : offset + covered;
}

interface FeedReach {
  readonly height: number;
  readonly content: number;
  readonly top: number;
  readonly bottom: number;
}

export interface FeedReturn {
  readonly begin: (at: FeedReach & { readonly offset: number }) => number | undefined;
  readonly resized: (at: FeedReach) => number | undefined;
  readonly rested: (offset: number) => boolean;
  readonly keyboardGone: (offset: number) => boolean;
  readonly over: () => boolean;
}

export function feedReturn(): FeedReturn {
  let end: number | undefined;
  let gone = false;

  const over = () => {
    const going = end !== undefined;
    end = undefined;

    return going;
  };

  const rested = (offset: number) => gone && end !== undefined && offset < end + 1 && over();

  const endOf = ({ height, content, top, bottom }: FeedReach) =>
    Math.max(-top, content + bottom - height);

  return {
    begin: ({ offset, ...reach }) => {
      const now = endOf(reach);
      end = offset > now ? now : undefined;
      gone = false;

      return end;
    },
    resized: (reach) => {
      const now = endOf(reach);

      if (end === undefined || end === now) return undefined;
      end = now;

      return end;
    },
    rested,
    keyboardGone: (offset) => {
      gone = true;

      return rested(offset);
    },
    over,
  };
}
