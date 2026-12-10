import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_FILTER, laterList } from "@repo/features/later-model";
import { LATER_SUBJECT, type LaterSubjectKind } from "@repo/features/later-wire";
import { heldValue } from "@repo/host/held-read";
import { type LaterKnownRow, useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useLaterHeld } from "./message-later.js";

const KNOWN_KINDS: ReadonlySet<string> = new Set<LaterSubjectKind>(Object.values(LATER_SUBJECT));

const NO_ROWS: readonly LaterLiveRow[] = [];

function known(row: LaterLiveRow): row is LaterLiveRow & LaterKnownRow {
  return KNOWN_KINDS.has(row.subject.kind);
}

export function useKnownLater() {
  const held = useLaterHeld();
  const rows = heldValue(held) ?? NO_ROWS;
  const listed = useMemo(() => rows.filter(known), [rows]);

  return { standing: held.standing, listed };
}

export function useLaterOverdue(): number {
  const { listed } = useKnownLater();
  const now = useMinute();

  return useMemo(
    () => laterList(listed, LATER_FILTER.OVERDUE, now).counts[LATER_FILTER.OVERDUE],
    [listed, now],
  );
}
