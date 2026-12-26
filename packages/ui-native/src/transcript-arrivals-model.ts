import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

function isSaid(item: TranscriptItem): item is SaidItem {
  return item.kind === TRANSCRIPT_ITEM.SAID;
}

interface Replied {
  readonly replies: number;
  readonly repliedAt: number | undefined;
}

export function replyArrived(was: number, now: Replied, openedAt: number): boolean {
  return now.replies > was && now.repliedAt !== undefined && now.repliedAt >= openedAt;
}

export interface Arrived {
  readonly rows: readonly SaidItem[];
  readonly grew: boolean;
}

const NONE_ARRIVED: Arrived = { rows: [], grew: false };

export function arrivedSince(
  was: readonly TranscriptItem[],
  now: readonly TranscriptItem[],
  { openedAt, animates }: { readonly openedAt: number; readonly animates: boolean },
): Arrived {
  if (!animates) return NONE_ARRIVED;

  const last = was.findLast(isSaid);
  const newest = now.findLast(isSaid);

  if (last === undefined || newest === undefined) return NONE_ARRIVED;

  if (last.place.row === newest.place.row) {
    const opensReplies =
      last.thread?.replies === 0 &&
      newest.thread !== undefined &&
      replyArrived(0, newest.thread, openedAt);

    return opensReplies ? { rows: [], grew: true } : NONE_ARRIVED;
  }

  const said = now.filter(isSaid);
  const heldSaid = was.filter(isSaid);
  const held = new Set(heldSaid.map(({ place }) => place.row));
  const from = said.findLastIndex(({ place }) => held.has(place.row));

  if (from < 0) return NONE_ARRIVED;
  const standing = new Set(said.map(({ place }) => place.row));

  let confirming = heldSaid.filter(
    (item) => !item.received && !standing.has(item.place.row),
  ).length;

  const rows = said.slice(from + 1).filter((item) => {
    if (!item.received && confirming > 0) {
      confirming -= 1;

      return false;
    }

    return item.at !== undefined && item.at >= openedAt;
  });

  return rows.length === 0 ? NONE_ARRIVED : { rows, grew: true };
}
