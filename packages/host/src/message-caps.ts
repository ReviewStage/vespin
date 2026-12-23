import type { MessageRow } from "@repo/features/messages-live";

const MESSAGE_CAP = { TOP: 500, REPLIES: 100, ITEM: 50 } as const;

export const MESSAGE_HOME = { ITEM: "item", AGENT: "agent" } as const;

export type MessageHome =
  | { readonly kind: typeof MESSAGE_HOME.ITEM; readonly itemId: string }
  | { readonly kind: typeof MESSAGE_HOME.AGENT; readonly agentId: string };

type Capped = Pick<
  MessageRow,
  "id" | "seq" | "chatId" | "threadRoot" | "broadcast" | "pinnedAt" | "itemId"
>;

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

function isTopLevel(row: Capped): boolean {
  return row.threadRoot === null || row.broadcast;
}

function repliesByRoot(rows: readonly Capped[]): ReadonlyMap<string, readonly Capped[]> {
  const replies = new Map<string, Capped[]>();

  for (const row of newestFirst(rows)) {
    if (row.threadRoot === null) continue;
    const thread = replies.get(row.threadRoot);

    if (thread === undefined) replies.set(row.threadRoot, [row]);
    else thread.push(row);
  }

  return replies;
}

export function pinnedRootsOf(
  rows: readonly Pick<MessageRow, "chatId" | "threadRoot" | "pinnedAt">[],
): ReadonlySet<string> {
  return new Set(
    rows.flatMap((row) => (row.pinnedAt === null ? [] : (row.threadRoot ?? row.chatId ?? []))),
  );
}

function sparedRoot(spared: ReadonlySet<string>, row: Capped): boolean {
  return row.threadRoot === null && row.chatId !== null && spared.has(row.chatId);
}

function agentCapped(rows: readonly Capped[], spared: ReadonlySet<string>): CappedOut {
  const own = rows.filter((row) => row.itemId === null);
  const top = newestFirst(own.filter(isTopLevel));
  const keptTop = top.slice(0, MESSAGE_CAP.TOP);
  const inTop = new Set(keptTop.map((row) => row.id));

  const keptRoots = new Set([...spared, ...pinnedRootsOf(own)]);

  const stays = (row: Capped) =>
    row.pinnedAt !== null || inTop.has(row.id) || sparedRoot(keptRoots, row);

  const roots = new Set(
    top.filter((row) => row.threadRoot === null && stays(row)).map((row) => row.chatId),
  );

  const rootCuts = new Map<string, number>();
  const inReplies = new Set<string>();

  for (const [root, thread] of repliesByRoot(own)) {
    const kept = roots.has(root) ? thread.slice(0, MESSAGE_CAP.REPLIES) : [];

    for (const row of kept) inReplies.add(row.id);
    const cut = lowestOf(kept);

    if (cut !== undefined && thread.some((row) => !inReplies.has(row.id) && !stays(row)))
      rootCuts.set(root, cut);
  }

  const gone = own.filter((row) => !stays(row) && !inReplies.has(row.id));
  const goneTop = gone.filter(isTopLevel);

  return {
    gone: gone.map((row) => row.id),
    cut: goneTop.length === 0 ? undefined : lowestOf(keptTop),
    rootCuts,
    goneRoots: goneTop.flatMap((row) =>
      row.threadRoot === null && row.chatId !== null ? [row.chatId] : [],
    ),
  };
}

export function cappedOut(
  home: MessageHome,
  rows: readonly Capped[],
  spared: ReadonlySet<string>,
): CappedOut {
  return home.kind === MESSAGE_HOME.ITEM ? itemCapped(rows) : agentCapped(rows, spared);
}
