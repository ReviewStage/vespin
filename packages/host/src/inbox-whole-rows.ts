import type { EntityPool, RowCollection } from "@repo/sync";
import { INBOX_THREAD, INBOX_THREADS_SCOPE, type PlacedInboxRow } from "./inbox-collections.js";
import type { InboxThreadsPage } from "./local-database.js";

const FIRST_SCREEN_ROWS = 40;

const PAGE_ROWS = 200;

export type InboxWholePool = Pick<EntityPool, "standing" | "row" | "adopt" | "invalidations">;

interface InboxWholeRead {
  readonly rows: readonly PlacedInboxRow[];
  readonly whole: boolean;
}

export interface InboxWholeRows {
  readonly read: () => InboxWholeRead | undefined;
  readonly watch: (heard: () => void) => () => void;
}

export function inboxWholeRows(
  pool: InboxWholePool,
  collection: RowCollection<PlacedInboxRow, string>,
  page: InboxThreadsPage | undefined,
): InboxWholeRows {
  const listeners = new Set<() => void>();
  const rows = new Map<string, PlacedInboxRow>();
  let unheard: (() => void) | undefined;
  let whole = false;
  let reading = false;
  let drawn: InboxWholeRead | undefined;

  const stands = () => pool.standing(INBOX_THREAD)?.collection === collection;

  const take = (ids: Iterable<string>) => {
    for (const id of ids) {
      const row = pool.row(INBOX_THREAD, id);

      if (row === undefined) rows.delete(id);
      else rows.set(id, row);
    }
  };

  const publish = () => {
    drawn = { rows: [...rows.values()], whole };

    for (const heard of listeners) heard();
  };

  const stop = () => {
    unheard?.();
    unheard = undefined;
  };

  const readPages = async (pageOf: InboxThreadsPage) => {
    let found = await pageOf(undefined, FIRST_SCREEN_ROWS);

    while (stands()) {
      pool.adopt(INBOX_THREAD, found.rows);
      take(found.rows.map(({ id }) => id));
      whole = !found.hasMore;

      if (whole || drawn === undefined) publish();

      if (!found.hasMore) return;
      found = await pageOf(found.nextCursor, PAGE_ROWS);
    }
  };

  const readOn = (pageOf: InboxThreadsPage) => {
    reading = true;

    readPages(pageOf)
      .catch((cause: unknown) => {
        console.error("The kept Inbox could not be read.", cause);
      })
      .finally(() => {
        reading = false;
      });
  };

  const start = () => {
    unheard = pool.invalidations.subscribe(
      [{ kind: INBOX_THREAD, scopeId: INBOX_THREADS_SCOPE }],
      ({ keys }) => {
        if (!stands()) return stop();
        take(keys);

        if (drawn !== undefined) publish();
      },
    );

    take(collection.keys());

    if (page !== undefined) return;
    whole = true;
    publish();
  };

  return {
    read: () => drawn,
    watch: (heard) => {
      listeners.add(heard);

      if (unheard === undefined) start();

      if (page !== undefined && !whole && !reading) readOn(page);

      return () => {
        listeners.delete(heard);
      };
    },
  };
}
