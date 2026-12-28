import { THREAD_KEY } from "@repo/features/messages-live";
import { Schema } from "effect";

export type ThreadKey =
  | { readonly kind: typeof THREAD_KEY.ITEM; readonly itemId: string }
  | { readonly kind: typeof THREAD_KEY.PINNED; readonly agentId: string }
  | { readonly kind: typeof THREAD_KEY.CHAT; readonly agentId: string; readonly root?: string };

const gapSchema = Schema.Struct({ below: Schema.Number, above: Schema.Number });

export type MessageGap = typeof gapSchema.Type;

function byKeySchema<Value extends Schema.Top>(value: Value) {
  return Schema.Struct({
    item: Schema.Record(Schema.String, value),
    chat: Schema.Record(
      Schema.String,
      Schema.Struct({
        top: Schema.optionalKey(value),
        pinned: Schema.optionalKey(value),
        roots: Schema.Record(Schema.String, value),
      }),
    ),
  });
}

const messageMarksSchema = Schema.Struct({
  cursors: byKeySchema(Schema.String),
  gaps: byKeySchema(Schema.Array(gapSchema)),
  floors: byKeySchema(Schema.Number),
});

export type MessageMarks = typeof messageMarksSchema.Type;

interface ByKey<Value> {
  readonly item: Readonly<Record<string, Value>>;
  readonly chat: Readonly<
    Record<
      string,
      {
        readonly top?: Value;
        readonly pinned?: Value;
        readonly roots: Readonly<Record<string, Value>>;
      }
    >
  >;
}

export const NO_MARKS: MessageMarks = {
  cursors: { item: {}, chat: {} },
  gaps: { item: {}, chat: {} },
  floors: { item: {}, chat: {} },
};

export const decodeMarks = Schema.decodeUnknownOption(messageMarksSchema);

function withEntry<Value>(
  record: Readonly<Record<string, Value>>,
  id: string,
  value: Value | undefined,
): Readonly<Record<string, Value>> {
  const { [id]: _left, ...rest } = record;

  return value === undefined ? rest : { ...rest, [id]: value };
}

function keptOf<Value>(byKey: ByKey<Value>, key: ThreadKey): Value | undefined {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return byKey.item[key.itemId];
    case THREAD_KEY.PINNED:
      return byKey.chat[key.agentId]?.pinned;
    case THREAD_KEY.CHAT: {
      const chat = byKey.chat[key.agentId];

      return key.root === undefined ? chat?.top : chat?.roots[key.root];
    }
  }
}

function keptWith<Value>(
  byKey: ByKey<Value>,
  key: ThreadKey,
  value: Value | undefined,
): ByKey<Value> {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return { ...byKey, item: withEntry(byKey.item, key.itemId, value) };

    case THREAD_KEY.PINNED: {
      const { pinned: _was, ...chat } = byKey.chat[key.agentId] ?? { roots: {} };
      const moved = value === undefined ? chat : { ...chat, pinned: value };

      return { ...byKey, chat: { ...byKey.chat, [key.agentId]: moved } };
    }

    case THREAD_KEY.CHAT: {
      const { top, roots, ...chat } = byKey.chat[key.agentId] ?? { roots: {} };

      const moved =
        key.root === undefined
          ? { ...chat, roots, ...(value === undefined ? undefined : { top: value }) }
          : {
              ...chat,
              ...(top === undefined ? undefined : { top }),
              roots: withEntry(roots, key.root, value),
            };

      return { ...byKey, chat: { ...byKey.chat, [key.agentId]: moved } };
    }
  }
}

function keptWithoutHome<Value>(byKey: ByKey<Value>, key: ThreadKey): ByKey<Value> {
  if (key.kind === THREAD_KEY.ITEM) {
    return { ...byKey, item: withEntry(byKey.item, key.itemId, undefined) };
  }

  return {
    ...byKey,
    chat: withEntry(byKey.chat, key.agentId, undefined),
  };
}

function holdsSeq(gap: MessageGap): boolean {
  return gap.above - gap.below > 1;
}

export function cursorOf(marks: MessageMarks, key: ThreadKey): string | undefined {
  return keptOf(marks.cursors, key);
}

export function cursorMoved(marks: MessageMarks, key: ThreadKey, next: string): MessageMarks {
  return { ...marks, cursors: keptWith(marks.cursors, key, next) };
}

export function homeForgotten(marks: MessageMarks, key: ThreadKey): MessageMarks {
  return {
    cursors: keptWithoutHome(marks.cursors, key),
    gaps: keptWithoutHome(marks.gaps, key),
    floors: keptWithoutHome(marks.floors, key),
  };
}

export function keyForgotten(marks: MessageMarks, key: ThreadKey): MessageMarks {
  return {
    cursors: keptWith<string>(marks.cursors, key, undefined),
    gaps: keptWith<readonly MessageGap[]>(marks.gaps, key, undefined),
    floors: keptWith<number>(marks.floors, key, undefined),
  };
}

export function gapsOf(marks: MessageMarks, key: ThreadKey): readonly MessageGap[] {
  return keptOf(marks.gaps, key) ?? [];
}

export function gapsMoved(
  marks: MessageMarks,
  key: ThreadKey,
  gaps: readonly MessageGap[],
): MessageMarks {
  return { ...marks, gaps: keptWith(marks.gaps, key, gaps.length === 0 ? undefined : gaps) };
}

export function floorIn(marks: MessageMarks, key: ThreadKey): number | undefined {
  return keptOf(marks.floors, key);
}

export function floorMoved(marks: MessageMarks, key: ThreadKey, floor: number): MessageMarks {
  return { ...marks, floors: keptWith(marks.floors, key, floor) };
}

export function readDownTo(marks: MessageMarks, key: ThreadKey): number | undefined {
  return newestGap(gapsOf(marks, key))?.above ?? floorIn(marks, key);
}

export function gapsCovered(
  gaps: readonly MessageGap[],
  from: number,
  to: number,
): readonly MessageGap[] {
  return gaps
    .flatMap((gap) => [
      { below: gap.below, above: Math.min(gap.above, from) },
      { below: Math.max(gap.below, to), above: gap.above },
    ])
    .filter(holdsSeq);
}

export function gapAdded(gaps: readonly MessageGap[], gap: MessageGap): readonly MessageGap[] {
  if (!holdsSeq(gap)) return gaps;
  const merged = { ...gap };

  const apart = gaps.filter((held) => {
    if (held.above < merged.below || held.below > merged.above) return true;
    merged.below = Math.min(merged.below, held.below);
    merged.above = Math.max(merged.above, held.above);

    return false;
  });

  return [...apart, merged].toSorted((one, other) => other.above - one.above);
}

export function newestGap(gaps: readonly MessageGap[]): MessageGap | undefined {
  return gaps.reduce<MessageGap | undefined>(
    (newest, gap) => (newest === undefined || gap.above > newest.above ? gap : newest),
    undefined,
  );
}
