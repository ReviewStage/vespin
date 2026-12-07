import type { MessageRow } from "@repo/features/messages-live";

const MESSAGE_CAP = { TOP: 500, REPLIES: 100, ITEM: 50 } as const;

export const MESSAGE_HOME = { ITEM: "item", AGENT: "agent" } as const;

export type MessageHome =
  | { readonly kind: typeof MESSAGE_HOME.ITEM; readonly itemId: string }
  | { readonly kind: typeof MESSAGE_HOME.AGENT; readonly agentId: string };

type Capped = Pick<MessageRow, "id" | "seq" | "chatId" | "threadRoot" | "pinnedAt" | "itemId">;

export interface CappedOut {
  readonly gone: readonly string[];
  readonly cut: number | undefined;
  readonly rootCuts: ReadonlyMap<string, number>;
  readonly goneRoots: readonly string[];
}

function newestFirst<Row extends Capped>(rows: readonly Row[]): readonly Row[] {
  return rows.toSorted((one, other) => other.seq - one.seq);
}

function lowestOf(rows: readonly Capped[]): number | undefined {
  return rows.reduce<number | undefined>(
    (lowest, row) => (lowest === undefined || row.seq < lowest ? row.seq : lowest),
    undefined,
  );
}

function itemCapped(rows: readonly Capped[]): CappedOut {
  const sorted = newestFirst(rows);
  const first = sorted.at(-1);
  const kept = sorted.slice(0, MESSAGE_CAP.ITEM);

  const gone = sorted
    .slice(MESSAGE_CAP.ITEM)
    .filter((row) => row !== first && row.pinnedAt === null)
    .map((row) => row.id);

  return {
    gone,
    cut: gone.length === 0 ? undefined : lowestOf(kept),
    rootCuts: new Map(),
    goneRoots: [],
  };
}

function agentCapped(rows: readonly Capped[]): CappedOut {
  const own = rows.filter((row) => row.itemId === null);
  const top = newestFirst(own.filter((row) => row.threadRoot === null));
  const keptTop = top.slice(0, MESSAGE_CAP.TOP);
  const goneTop = top.slice(MESSAGE_CAP.TOP).filter((row) => row.pinnedAt === null);
  const goneTopIds = new Set(goneTop.map((row) => row.id));
  const roots = new Set(top.filter((row) => !goneTopIds.has(row.id)).map((row) => row.chatId));
  const replies = new Map<string, Capped[]>();

  for (const row of newestFirst(own)) {
    if (row.threadRoot !== null)
      replies.set(row.threadRoot, [...(replies.get(row.threadRoot) ?? []), row]);
  }

  const rootCuts = new Map<string, number>();

  const goneReplies = [...replies].flatMap(([root, thread]) => {
    const kept = roots.has(root) ? thread.slice(0, MESSAGE_CAP.REPLIES) : [];
    const gone = thread.slice(kept.length).filter((row) => row.pinnedAt === null);
    const cut = lowestOf(kept);

    if (gone.length > 0 && cut !== undefined) rootCuts.set(root, cut);

    return gone.map((row) => row.id);
  });

  return {
    gone: [...goneTop.map((row) => row.id), ...goneReplies],
    cut: goneTop.length === 0 ? undefined : lowestOf(keptTop),
    rootCuts,
    goneRoots: goneTop.flatMap((row) => (row.chatId === null ? [] : [row.chatId])),
  };
}

export function cappedOut(home: MessageHome, rows: readonly Capped[]): CappedOut {
  return home.kind === MESSAGE_HOME.ITEM ? itemCapped(rows) : agentCapped(rows);
}
