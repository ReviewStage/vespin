/**
 * inbox-feed-proto.ts -- THROWAWAY prototype of the Inbox feed redesign options A, B and C (STAG-11043); never merged.
 *
 * `?proto=a|b|c` picks an option for the tab's session. The store below
 * lives at module level, so a list's members, order, and the replies seen
 * survive the feed's remount on every visit, as the design asks.
 */

import { type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import { FEED_LIST, type FeedList, type FeedOrder } from "@repo/features/inbox-feed-model";
import { INBOX_MESSAGE_AUTHOR, type InboxItem, type InboxMessage } from "@repo/features/inbox-wire";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { createContext, useContext } from "react";

export const PROTO_OPTION = { A: "a", B: "b", C: "c" } as const;

export type ProtoOption = (typeof PROTO_OPTION)[keyof typeof PROTO_OPTION];

const PROTO_KEY = "vespin.proto";

function readProto(): ProtoOption | undefined {
  if (typeof window === "undefined") return undefined;
  const named = new URLSearchParams(window.location.search).get("proto");

  if (named !== null) window.sessionStorage.setItem(PROTO_KEY, named);
  const kept = named ?? window.sessionStorage.getItem(PROTO_KEY);

  return Object.values(PROTO_OPTION).find((each) => each === kept);
}

export const PROTO: ProtoOption | undefined = readProto();

export interface ProtoStore {
  order: FeedOrder | undefined;
  readonly listed: Map<FeedList, readonly string[]>;
  readonly seen: Map<string, number>;
  readonly fresh: Map<string, number>;
  readonly pending: Set<string>;
  readonly wasNeed: Set<string>;
  readonly read: Map<string, number>;
  readonly arrivals: Map<string, ManagerThreadView["replies"]>;
  listeners: Set<() => void>;
}

export const protoStore: ProtoStore = {
  order: undefined,
  listed: new Map(),
  seen: new Map(),
  fresh: new Map(),
  pending: new Set(),
  wasNeed: new Set(),
  read: new Map(),
  arrivals: new Map(),
  listeners: new Set(),
};

export function protoRefresh(): void {
  protoStore.order = undefined;
  protoStore.listed.clear();
  protoStore.fresh.clear();
  protoStore.pending.clear();
  protoStore.wasNeed.clear();
}

interface ProtoStanding {
  readonly key: string;
  readonly unread: boolean;
  readonly need?: unknown;
}

function takes(option: ProtoOption, list: FeedList, entry: ProtoStanding): boolean {
  if (list === FEED_LIST.ALL) return true;
  const needs = entry.need !== undefined;

  if (option === PROTO_OPTION.A)
    return list === FEED_LIST.NEEDS_YOU ? needs : entry.unread || needs;

  if (option === PROTO_OPTION.B) return needs || entry.unread;

  return list === FEED_LIST.NEEDS_YOU ? needs : entry.unread;
}

export function protoListed<Entry extends ProtoStanding>(
  option: ProtoOption,
  entries: readonly Entry[],
  list: FeedList,
  held: readonly string[],
): { readonly held: readonly string[]; readonly entries: readonly Entry[] } {
  const kept = new Set(held);
  const listed = entries.filter((entry) => takes(option, list, entry) || kept.has(entry.key));

  return { held: listed.map((entry) => entry.key), entries: listed };
}

/** Option B's Inbox: Needs you over New, each card standing in the section it first stood in. */
export function protoSections<Entry extends ProtoStanding>(
  entries: readonly Entry[],
): { readonly needs: readonly Entry[]; readonly fresh: readonly Entry[] } {
  for (const entry of entries) if (entry.need !== undefined) protoStore.wasNeed.add(entry.key);

  return {
    needs: entries.filter((entry) => protoStore.wasNeed.has(entry.key)),
    fresh: entries.filter((entry) => !protoStore.wasNeed.has(entry.key)),
  };
}

/** Counts each reply that lands on a card already drawn, so the card can say "N new". */
export function protoNoteActivity(entries: readonly { key: string; activityAt: number }[]): void {
  for (const entry of entries) {
    const was = protoStore.seen.get(entry.key);

    if (was !== undefined && entry.activityAt > was) {
      protoStore.fresh.set(entry.key, (protoStore.fresh.get(entry.key) ?? 0) + 1);
      protoStore.pending.add(entry.key);
    }

    protoStore.seen.set(entry.key, entry.activityAt);
  }
}

/** The threads with every reply the prototype made up for them laid after their own. */
export function protoThreads(threads: readonly ManagerThreadView[]): readonly ManagerThreadView[] {
  if (protoStore.arrivals.size === 0) return threads;

  return threads.map((thread) => {
    const landed = protoStore.arrivals.get(String(thread.rootSeq));

    if (landed === undefined || landed.length === 0) return thread;
    const last = landed.at(-1);

    return {
      ...thread,
      replies: [...thread.replies, ...landed],
      replyCount: thread.replyCount + landed.length,
      lastActivityAt: last?.createdAt ?? thread.lastActivityAt,
      unread: true,
    };
  });
}

const ARRIVAL_WORDS = [
  "Merged. Closing the task.",
  "CI is green again; the flaky test was a clock race.",
  "Picked the shorter copy. Shipping it with the release.",
] as const;

/** Lands a made-up reply from the thread's Manager on the thread whose root is `rootSeq`. */
export function protoArrive(threads: readonly ManagerThreadView[], rootSeq: string): boolean {
  const thread = threads.find((each) => String(each.rootSeq) === rootSeq);

  if (thread === undefined) return false;
  const template = thread.replies.find((each) => each.authorUserId === null) ?? thread.root;
  const landed = protoStore.arrivals.get(rootSeq) ?? [];
  const at = Date.now();

  protoStore.arrivals.set(rootSeq, [
    ...landed,
    {
      ...template,
      id: `proto-${rootSeq}-${landed.length}`,
      createdAt: at,
      text: ARRIVAL_WORDS[landed.length % ARRIVAL_WORDS.length] ?? "",
    },
  ]);

  for (const listener of protoStore.listeners) listener();

  return true;
}

export const ProtoKeyContext = createContext<string | undefined>(undefined);

export function useProtoFresh(): number | undefined {
  const key = useContext(ProtoKeyContext);

  if (PROTO === undefined || key === undefined) return undefined;

  return protoStore.fresh.get(key);
}

const itemArrivals = new Map<string, InboxMessage[]>();

/** The Inbox's rows and whole items with every reply the prototype made up for them laid after their own. */
export function protoItems<Holder, Row extends InboxRow>(
  groups: readonly { readonly holder: Holder; readonly items: readonly Row[] }[],
  whole: ReadonlyMap<string, InboxItem>,
): {
  readonly groups: readonly { readonly holder: Holder; readonly items: readonly Row[] }[];
  readonly whole: ReadonlyMap<string, InboxItem>;
} {
  if (itemArrivals.size === 0) return { groups, whole };
  const nextWhole = new Map(whole);

  const nextGroups = groups.map(({ holder, items }) => ({
    holder,
    items: items.map((row) => {
      const landed = itemArrivals.get(row.id);

      if (landed === undefined) return row;
      const held = whole.get(row.id);
      const base = held?.thread ?? row.digest.tail;
      const last = landed.at(-1);
      const { digest: _digest, ...fields } = row;

      const item = {
        ...(held ?? fields),
        thread: [...base.filter((each) => !landed.includes(each)), ...landed],
        updatedAt: last?.createdAt ?? row.updatedAt,
        revision: (held?.revision ?? row.revision) + landed.length,
        unread: true,
      } as InboxItem;

      nextWhole.set(row.id, item);

      return { ...row, ...inboxRowOf(item) } as Row;
    }),
  }));

  return { groups: nextGroups, whole: nextWhole };
}

/** Lands a made-up reply from the item's agent on the Inbox item `itemId`. */
export function protoArriveItem<Row extends InboxRow>(
  groups: readonly { readonly items: readonly Row[] }[],
  whole: ReadonlyMap<string, InboxItem>,
  itemId: string,
): boolean {
  const row = groups.flatMap(({ items }) => items).find((each) => each.id === itemId);

  if (row === undefined) return false;
  const thread = whole.get(itemId)?.thread ?? row.digest.tail;
  const template =
    thread.findLast((each) => each.author === INBOX_MESSAGE_AUTHOR.AGENT) ?? thread.at(-1);

  if (template === undefined) return false;
  const landed = itemArrivals.get(itemId) ?? [];
  const words = ARRIVAL_WORDS[landed.length % ARRIVAL_WORDS.length] ?? "";
  const hex = (Date.now() % 0xffffffffffff).toString(16).padStart(12, "0");

  itemArrivals.set(itemId, [
    ...landed,
    {
      id: `00000000-0000-4000-8000-${hex}`,
      author: template.author,
      ...(template.member === undefined ? {} : { member: template.member }),
      text: words,
      createdAt: Date.now(),
    },
  ]);

  for (const listener of protoStore.listeners) listener();

  return true;
}
