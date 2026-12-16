import { Schema as EffectSchema, Option } from "effect";
import type { InboxRow } from "./inbox-digest.js";
import { FEED_ENTRY, type FeedEntry, feedNeedsYouCount } from "./inbox-feed-model.js";
import { holderName, INBOX_LINE, type InboxAnyHolder, inboxLineKind } from "./inbox-list-model.js";
import { INBOX_STATUS } from "./inbox-wire.js";
import { storedTitle } from "./plain-words.js";

const INBOX_WIDGET_BOUNDS = {
  MAX_ROWS: 3,
  MAX_IDS: 100,
  MAX_TITLE_CHARS: 80,
} as const;

const INBOX_WIDGET_ASK = {
  DECIDE: INBOX_LINE.DECIDE,
  DO: INBOX_LINE.DO,
  ANSWER: INBOX_LINE.ANSWER,
} as const;

const title = EffectSchema.String.check(
  EffectSchema.isMaxLength(INBOX_WIDGET_BOUNDS.MAX_TITLE_CHARS),
);

const inboxWidgetRowSchema = EffectSchema.Struct({
  id: EffectSchema.NonEmptyString,
  title,
  task: title,
  ask: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(INBOX_WIDGET_ASK))),
});

type InboxWidgetRow = typeof inboxWidgetRowSchema.Type;

const inboxWidgetSnapshotSchema = EffectSchema.Struct({
  workspace: EffectSchema.String,
  workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  waiting: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  wholeAccount: EffectSchema.Boolean,
  ids: EffectSchema.Array(EffectSchema.NonEmptyString).check(
    EffectSchema.isMaxLength(INBOX_WIDGET_BOUNDS.MAX_IDS),
  ),
  rows: EffectSchema.Array(inboxWidgetRowSchema).check(
    EffectSchema.isMaxLength(INBOX_WIDGET_BOUNDS.MAX_ROWS),
  ),
});

export type InboxWidgetSnapshot = typeof inboxWidgetSnapshotSchema.Type;

const snapshotJsonSchema = EffectSchema.fromJsonString(inboxWidgetSnapshotSchema);
const readSnapshotJson = EffectSchema.decodeUnknownOption(snapshotJsonSchema);

export interface InboxWidgetSource {
  readonly workspace: string;
  readonly workspaceId: string;
  readonly workspaces: number;
  readonly entries: readonly FeedEntry[];
}

interface WaitingThread {
  readonly activityAt: number;
  readonly holder: InboxAnyHolder;
  readonly item: InboxRow;
  readonly ids: readonly string[];
}

function rowAsk(kind: ReturnType<typeof inboxLineKind>): Pick<InboxWidgetRow, "ask"> {
  const ask = Object.values(INBOX_WIDGET_ASK).find((each) => each === kind);

  return ask === undefined ? {} : { ask };
}

function managerThreadWaiting(
  entry: Extract<FeedEntry, { readonly kind: typeof FEED_ENTRY.MANAGER_THREAD }>,
): WaitingThread | undefined {
  const open = entry.asks.filter(({ item }) => item.status === INBOX_STATUS.OPEN);
  const newest = open.at(-1) ?? entry.asks.at(-1);

  if (newest === undefined) return undefined;

  const ids = open.length === 1 ? [newest.item.id] : [];

  return { ...newest, activityAt: entry.activityAt, ids };
}

function waitingThread(entry: FeedEntry): WaitingThread | undefined {
  if (entry.need === undefined) return undefined;

  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return { ...entry, ids: [entry.item.id] };
    case FEED_ENTRY.MANAGER_THREAD:
      return managerThreadWaiting(entry);
    case FEED_ENTRY.AGENT_FAILED:
      return undefined;
  }
}

export function inboxWidgetSnapshot(source: InboxWidgetSource): InboxWidgetSnapshot {
  const { workspace, workspaceId, workspaces, entries } = source;

  const waiting = entries
    .flatMap((entry) => waitingThread(entry) ?? [])
    .toSorted((a, b) => b.activityAt - a.activityAt);

  const clipped = (words: string) => words.slice(0, INBOX_WIDGET_BOUNDS.MAX_TITLE_CHARS);

  const rows = waiting.slice(0, INBOX_WIDGET_BOUNDS.MAX_ROWS).map(({ holder, item }) => ({
    id: item.id,
    title: clipped(storedTitle(item.title)),
    task: clipped(holderName(holder)),
    ...rowAsk(inboxLineKind(item)),
  }));

  const ids = waiting.flatMap((thread) => thread.ids).slice(0, INBOX_WIDGET_BOUNDS.MAX_IDS);

  return {
    workspace,
    workspaceId,
    waiting: feedNeedsYouCount(entries),
    wholeAccount: workspaces === 1,
    ids,
    rows,
  };
}

export function inboxWidgetAfterSettle(
  snapshot: InboxWidgetSnapshot,
  itemId: string,
): InboxWidgetSnapshot {
  const held = snapshot.ids.includes(itemId);
  const waiting = held ? Math.max(0, snapshot.waiting - 1) : snapshot.waiting;
  const ids = snapshot.ids.filter((id) => id !== itemId);
  const rows = snapshot.rows.filter((row) => row.id !== itemId).slice(0, waiting);

  return { ...snapshot, waiting, ids, rows };
}

export function inboxWidgetSnapshotJson(snapshot: InboxWidgetSnapshot): string {
  return EffectSchema.encodeSync(snapshotJsonSchema)(snapshot);
}

export function inboxWidgetSnapshotOf(json: string): InboxWidgetSnapshot | undefined {
  return Option.getOrUndefined(readSnapshotJson(json));
}
