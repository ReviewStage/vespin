import type { InboxRowsSource, PlacedInboxRow } from "@repo/host/inbox-rows";
import { useLayoutEffect, useState } from "react";

type RowSource = Pick<InboxRowsSource, "row" | "watch">;

function sameRows<T>(one: readonly T[], other: readonly T[]): boolean {
  return one.length === other.length && one.every((row, at) => row === other[at]);
}

function readRows(source: RowSource, ids: readonly string[]): readonly PlacedInboxRow[] {
  return [...new Set(ids)].flatMap((id) => {
    const row = source.row(id);

    return row === undefined ? [] : [row];
  });
}

export function useInboxRowsByIds(source: RowSource, ids: readonly string[] | undefined) {
  const [read, setRead] = useState(() => ({
    source,
    ids,
    rows: ids === undefined ? undefined : readRows(source, ids),
  }));

  useLayoutEffect(() => {
    const keys = read.ids;

    if (keys === undefined) return;

    const update = () => {
      const rows = readRows(read.source, keys);

      setRead((current) =>
        current.source !== read.source ||
        current.ids !== keys ||
        (current.rows !== undefined && sameRows(current.rows, rows))
          ? current
          : { ...current, rows },
      );
    };

    const stop = read.source.watch(update);
    update();

    return stop;
  }, [read.source, read.ids]);

  if (
    source !== read.source ||
    (ids !== read.ids && (ids === undefined || read.ids === undefined || !sameRows(ids, read.ids)))
  ) {
    const rows = ids === undefined ? undefined : readRows(source, ids);
    setRead({ source, ids, rows });

    return rows;
  }

  return read.rows;
}
