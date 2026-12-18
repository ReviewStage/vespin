import type { StandingShareSurface } from "@repo/features/voice-wire";

export const SHARE_MARK_KIND = {
  SHARED: "shared",
  STOPPED: "stopped",
} as const;

export type CallShareMark =
  | {
      readonly kind: typeof SHARE_MARK_KIND.SHARED;
      readonly agentId: string;
      readonly at: number;
      readonly surface: StandingShareSurface;
    }
  | {
      readonly kind: typeof SHARE_MARK_KIND.STOPPED;
      readonly agentId: string;
      readonly at: number;
      readonly lengthMs: number;
    };

export interface PlacedShareMarks {
  readonly before: ReadonlyMap<string, readonly CallShareMark[]>;
  readonly after: readonly CallShareMark[];
}

interface MarkedRow {
  readonly id: string;
  readonly sentAt: number | undefined;
}

export const NO_SHARE_MARKS: PlacedShareMarks = { before: new Map(), after: [] };

export function placeShareMarks(
  rows: readonly MarkedRow[],
  marks: readonly CallShareMark[],
): PlacedShareMarks {
  if (marks.length === 0) return NO_SHARE_MARKS;
  const before = new Map<string, CallShareMark[]>();
  const after: CallShareMark[] = [];

  for (const mark of [...marks].sort((left, right) => left.at - right.at)) {
    const row = rows.find((each) => each.sentAt !== undefined && each.sentAt > mark.at);

    if (row === undefined) after.push(mark);
    else before.set(row.id, [...(before.get(row.id) ?? []), mark]);
  }

  return { before, after };
}
