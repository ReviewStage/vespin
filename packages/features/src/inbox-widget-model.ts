import { Schema as EffectSchema, Option } from "effect";
import {
  holderName,
  INBOX_LINE,
  type InboxAnyHolder,
  type InboxGroup,
  inboxAtNow,
  inboxLineKind,
  waitsOnReaderNow,
} from "./inbox-list-model.js";
import { cardTitle } from "./plain-words.js";

const INBOX_WIDGET_BOUNDS = {
  MAX_ROWS: 3,
  MAX_IDS: 100,
  MAX_TITLE_CHARS: 80,
} as const;

export const INBOX_WIDGET_ASK = {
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
  readonly workspaces: number;
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly readerId: string | undefined;
  readonly now: number;
}

function rowAsk(kind: ReturnType<typeof inboxLineKind>): Pick<InboxWidgetRow, "ask"> {
  const ask = Object.values(INBOX_WIDGET_ASK).find((each) => each === kind);

  return ask === undefined ? {} : { ask };
}

export function inboxWidgetSnapshot(source: InboxWidgetSource): InboxWidgetSnapshot {
  const { workspace, workspaces, groups, readerId, now } = source;

  const waiting = inboxAtNow(groups, now)
    .flatMap(({ holder, items }) => items.map((item) => ({ holder, item })))
    .filter(({ item }) => waitsOnReaderNow(item, readerId, now))
    .toSorted((a, b) => b.item.updatedAt - a.item.updatedAt);

  const clipped = (words: string) => words.slice(0, INBOX_WIDGET_BOUNDS.MAX_TITLE_CHARS);

  const rows = waiting.slice(0, INBOX_WIDGET_BOUNDS.MAX_ROWS).map(({ holder, item }) => ({
    id: item.id,
    title: clipped(cardTitle(item.title)),
    task: clipped(holderName(holder)),
    ...rowAsk(inboxLineKind(item)),
  }));

  const ids = waiting.slice(0, INBOX_WIDGET_BOUNDS.MAX_IDS).map(({ item }) => item.id);

  return { workspace, waiting: waiting.length, wholeAccount: workspaces === 1, ids, rows };
}

export function inboxWidgetAfterSettle(
  snapshot: InboxWidgetSnapshot,
  itemId: string,
  badge: number | undefined,
): InboxWidgetSnapshot {
  const held = snapshot.ids.includes(itemId);

  const waiting =
    snapshot.wholeAccount && badge !== undefined
      ? Math.max(0, Math.trunc(badge))
      : held
        ? Math.max(0, snapshot.waiting - 1)
        : snapshot.waiting;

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
